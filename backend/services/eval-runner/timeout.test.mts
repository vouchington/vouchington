import { loadTestEvalActor } from '@voucha/test-helpers/entities/eval-actor'
import { geminiConfig } from '@services/ai-usage/gemini-config'
import { once } from 'node:events'
import { ModelProviderError } from '@vouchington/ai/providers'
import { evalConfig } from '@services/evals/config'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { describe, expect, it, vi, onTestFinished } from 'vitest'
import { claimEvalJob, listDueEvalJobs } from '@services/evals/job-store'
import {
  setupBatch as setup,
  setup as setupClassifier,
  storyResponse as response,
} from '@voucha/test-helpers/entities/eval-worker'
import {
  ageEvalJob,
  changeProgressDuringPoll,
  readEvalPollState,
} from '../../test-helpers/data-stores/psql/eval-job-expiry.mts'
import { removeEvalCaseFixture } from '../../test-helpers/data-stores/psql/eval-cases.mts'
import { listEvalRuns } from '@services/evals'
import { makeEvalDue } from '../../test-helpers/data-stores/psql/eval-runner.mts'
import { requestEvalRun, processEvalJob } from './index.mts'

describe('eval pilot deadline', () => {
  it('applies the configured pilot deadline to platform Gemini Decisions', async () => {
    const { id, request, caseId, history } = await setupClassifier(true, 'gemini')
    onTestFinished(overrideDynamicConfigFieldsForTest(geminiConfig, { enabled: true }))
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { pilot_timeout_seconds: 1 }))
    vi.stubEnv('GEMINI_API_KEY', 'synthetic-test-key')
    onTestFinished(() => {
      vi.unstubAllEnvs()
    })
    const job = await requestEvalRun(await loadTestEvalActor(id), {
      ...request,
      pilotCaseId: caseId,
    })
    await processEvalJob(job, {
      checkCap: async () => null,
      decisionFetch: async (_, init) => {
        await once(init!.signal!, 'abort')
        throw new Error('request interrupted')
      },
    })
    expect((await history()).attempts).toMatchObject([{ error_kind: 'timeout' }])
  })
  it('aborts a stalled request and publishes a timeout within the original claim', async () => {
    const { id, request, caseId, history } = await setup(true)
    const job = await requestEvalRun(await loadTestEvalActor(id), {
      ...request,
      pilotCaseId: caseId,
    })
    const restore = overrideDynamicConfigFieldsForTest(evalConfig, { pilot_timeout_seconds: 1 })
    let reclaimed = true
    try {
      await processEvalJob(job, {
        checkCap: async () => null,
        pilot: async (_, __, options) => {
          const signal = options!.signal!
          await once(signal, 'abort')
          reclaimed = Boolean(await claimEvalJob(job))
          // The SDK may wrap an abort in its own transport error.
          throw new Error('request interrupted')
        },
      })
    } finally {
      restore()
    }
    expect(reclaimed).toBe(false)
    const { run, attempts } = await history()
    expect(run.status).toBe('failed')
    expect(attempts).toMatchObject([
      { error_kind: 'timeout', raw_output: null, cost_microunits: '0' },
    ])
  })
})

describe('eval receipt reconciliation', () => {
  it.each(['active', 'refused'])(
    'defers a pending poll for a batch (%s) without overwriting stored progress',
    async state => {
      const { id, request } = await setup()
      const job = await requestEvalRun(await loadTestEvalActor(id), { ...request, attempts: 3 })
      await processEvalJob(job, { checkCap: async () => null, submit: async () => 'paid' })
      const target = state === 'refused' ? await ageEvalJob(job) : job
      // The first refused poll must checkpoint the refusal before later polls can defer.
      if (state === 'refused') await processEvalJob(target, { poll: async () => null })
      await makeEvalDue(target)
      let stored: Awaited<ReturnType<typeof changeProgressDuringPoll>> | undefined
      await processEvalJob(target, {
        poll: async () => {
          // The runner has claimed a ten-minute lease and loaded its copy of progress.
          stored = await changeProgressDuringPoll(target)
          return null
        },
      })
      expect(stored?.progress).toMatchObject({ judgeCostMicrounits: 123 })
      const after = await readEvalPollState(target)
      expect(after.deferred).toBe(true)
      expect(after.due_at.getTime()).toBeLessThan(stored!.due_at.getTime())
      expect(after.progress).toEqual(stored!.progress)
    },
  )

  it('counts the paid batch even when its only case was pruned before settlement', async () => {
    const { id, request, caseId } = await setup()
    const job = await requestEvalRun(await loadTestEvalActor(id), { ...request, attempts: 5 })
    const submit = vi.fn<() => Promise<string>>(async () => 'paid')
    await processEvalJob(job, { checkCap: async () => null, submit })
    await removeEvalCaseFixture(caseId)
    await makeEvalDue(job)
    await processEvalJob(job, {
      submit,
      poll: async (_, batch, items) => {
        expect(batch).toBe('paid')
        return new Map(items.map(item => [item.id, { result: response() }]))
      },
    })
    expect(submit).toHaveBeenCalledOnce()
    const {
      results: [run],
    } = await listEvalRuns(await loadTestEvalActor(id), request.evalSetId)
    expect(run?.status).toBe('cancelled')
    expect(Number(run?.agent_cost_microunits)).toBeGreaterThan(0)
  })

  it('keeps an expired paid receipt through cleanup until its cost can be published', async () => {
    const { id, request, history } = await setup()
    const job = await requestEvalRun(await loadTestEvalActor(id), { ...request, attempts: 5 })
    const submit = vi.fn<() => Promise<string>>(async () => 'paid')
    await processEvalJob(job, { checkCap: async () => null, submit })
    const expired = await ageEvalJob(job)
    const restore = overrideDynamicConfigFieldsForTest(evalConfig, {
      global_enabled: false,
    })
    try {
      expect(await listDueEvalJobs(25)).toContain(expired)
      const pending = vi.fn<() => Promise<null>>(async () => null)
      await processEvalJob(expired, { submit, poll: pending })
      expect(pending).toHaveBeenCalledOnce()
      await makeEvalDue(expired)
      await processEvalJob(expired, { submit, poll: pending })
      expect(pending).toHaveBeenCalledTimes(2)
      expect(await claimEvalJob(expired)).toBeUndefined()
      await makeEvalDue(expired)
      await listDueEvalJobs(25)
      await processEvalJob(expired, {
        submit,
        poll: async (_, batch, items) => {
          expect(batch).toBe('paid')
          return new Map(items.map(item => [item.id, { result: response() }]))
        },
      })
      expect(submit).toHaveBeenCalledOnce()
    } finally {
      restore()
    }
    const { run, attempts } = await history()
    expect(run.status).toBe('cancelled')
    expect(Number(run.agent_cost_microunits)).toBeGreaterThan(0)
    expect(attempts).toHaveLength(2)
    expect(attempts.every(a => a.raw_output === null && a.error_kind === 'cancelled')).toBe(true)
  })

  it('publishes unavailable history after the receipt deadline even with credentials missing and gates off', async () => {
    const { id, request, history } = await setup(true)
    const job = await requestEvalRun(await loadTestEvalActor(id), { ...request, attempts: 5 })
    await processEvalJob(job, { checkCap: async () => null, submit: async () => 'pending' })
    const expired = await ageEvalJob(job)
    const error = new ModelProviderError('client-unavailable', 'missing key', {
      retryClass: 'permanent',
    })
    const poll = vi.fn<() => Promise<never>>().mockRejectedValue(error)
    await expect(processEvalJob(expired, { poll })).rejects.toBe(error)
    await makeEvalDue(expired)
    const restore = overrideDynamicConfigFieldsForTest(evalConfig, {
      global_enabled: false,
      receipt_retention_days: 7,
    })
    try {
      await listDueEvalJobs(25)
      await processEvalJob(expired, { poll })
    } finally {
      restore()
    }
    expect(poll).toHaveBeenCalledOnce()
    await makeEvalDue(expired)
    expect(await claimEvalJob(expired)).toBeUndefined()
    const { run, attempts } = await history()
    expect(run.status).toBe('cancelled')
    expect(attempts).toHaveLength(2)
    for (const attempt of attempts) {
      expect(attempt).toMatchObject({
        error_kind: 'provider',
        grader_detail: { reason: 'receipt_unavailable' },
        raw_output: null,
      })
    }
  })

  it.each([false, true])(
    'closes an unavailable receipt after retry (expired=%s)',
    async expired => {
      const { id, request, history } = await setup(true)
      const job = await requestEvalRun(await loadTestEvalActor(id), { ...request, attempts: 5 })
      const submit = vi.fn<() => Promise<string>>(async () => 'missing')
      await processEvalJob(job, { checkCap: async () => null, submit })
      const active = expired ? await ageEvalJob(job) : job
      await makeEvalDue(active)
      async function retryPoll(error: Error) {
        await expect(
          processEvalJob(active, {
            poll: async () => {
              throw error
            },
          }),
        ).rejects.toBe(error)
        await makeEvalDue(active)
      }
      await retryPoll(Object.assign(new Error('busy'), { status: 429 }))
      await retryPoll(Object.assign(new Error('unauthorized'), { status: 401 }))
      await retryPoll(
        new ModelProviderError('client-unavailable', 'missing key', { retryClass: 'permanent' }),
      )
      await listDueEvalJobs(25)
      await processEvalJob(active, {
        submit,
        poll: async () => {
          throw Object.assign(new Error('private provider detail'), { status: expired ? 410 : 404 })
        },
      })
      expect(submit).toHaveBeenCalledOnce()
      const { run, attempts } = await history()
      expect(run.status).toBe('cancelled')
      expect(Number(run.agent_cost_microunits)).toBe(0)
      expect(attempts).toHaveLength(2)
      for (const attempt of attempts) {
        expect(attempt.error_kind).toBe('provider')
        expect(attempt.grader_detail).toEqual({ reason: 'receipt_unavailable' })
        expect(attempt.raw_output).toBeNull()
      }
    },
  )
})

import { ModelProviderError } from '@vouchington/ai/providers'
import { evalConfig } from '@services/evals/config'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { describe, expect, it, vi } from 'vitest'
import { listDueEvalJobs } from '@services/evals/job-store'
import { setup, response } from '@voucha/test-helpers/entities/eval-worker'
import { ageEvalJob } from '../../test-helpers/data-stores/psql/eval-job-expiry.mts'
import { makeEvalDue } from '../../test-helpers/data-stores/psql/eval-runner.mts'
import { requestEvalRun, processEvalJob } from './index.mts'

describe('eval receipt reconciliation', () => {
  it('keeps an expired paid receipt through cleanup until its cost can be published', async () => {
    const { id, request, history } = await setup()
    const job = await requestEvalRun(id, { ...request, attempts: 5 })
    const submit = vi.fn<() => Promise<string>>(async () => 'paid')
    await processEvalJob(job, { checkCap: async () => null, submit })
    const expired = await ageEvalJob(job)
    const restore = overrideDynamicConfigFieldsForTest(evalConfig, {
      admin_enabled: false,
      moderator_enabled: false,
    })
    try {
      expect(await listDueEvalJobs(25)).toContain(expired)
      const pending = vi.fn<() => Promise<null>>(async () => null)
      await processEvalJob(expired, { submit, poll: pending })
      expect(pending).toHaveBeenCalledOnce()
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

  it.each([false, true])(
    'closes an unavailable receipt after retry (expired=%s)',
    async expired => {
      const { id, request, history } = await setup(true)
      const job = await requestEvalRun(id, { ...request, attempts: 5 })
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

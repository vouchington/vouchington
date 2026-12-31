import { StructuredDecisionError } from '@vouchington/ai/structured-decisions'
import {
  sentryCaptureExceptionMock,
  sentryCaptureMessageMock,
} from '../../test-helpers/vitest.setup.sentry-mock.mts'
import { loadEvalJobActor } from '@services/evals/authorization'
import { geminiConfig } from '@services/ai-usage/gemini-config'
import { onTestFinished, describe, expect, it, vi } from 'vitest'
import { background } from '@queues/background/queues'
import { readEnqueuedJob } from '@voucha/test-helpers'
import { setup, response } from '@voucha/test-helpers/entities/eval-worker'
import { addEvalCase } from '@services/evals'
import { claimEvalJob, checkpointEvalJob } from '@services/evals/job-store'
import {
  createEvalPrompt,
  productionEffects,
} from '../../test-helpers/data-stores/psql/eval-runner.mts'
import { processEvalJob, requestEvalRun } from './index.mts'
import { evalConfig } from '@services/evals/config'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import type { runEvalDecision } from './decisions.mts'

function decisions() {
  return vi.fn<typeof runEvalDecision>(async () => ({ result: response('openai') }))
}

describe('synchronous Decisions arms', () => {
  it('refuses Flash as a classifier instead of substituting a Decisions model', async () => {
    const { id, request } = await setup(true, 'flash')
    await expect(
      requestEvalRun(await loadEvalJobActor(id), { ...request, attempts: 3 }),
    ).rejects.toMatchObject({ status: 400 })
  })
  it('reports only the decision code and status from a rejected request', async () => {
    const { id, request, caseId, history } = await setup(true, 'openai')
    const job = await requestEvalRun(await loadEvalJobActor(id), {
      ...request,
      pilotCaseId: caseId,
    })
    sentryCaptureExceptionMock.mockClear()
    await processEvalJob(job, {
      checkCap: async () => null,
      decide: async () => {
        throw new StructuredDecisionError('provider-error', 'private request content', 400)
      },
    })
    expect(sentryCaptureExceptionMock).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Eval decisions failed (400)' }),
      expect.objectContaining({
        extra: expect.objectContaining({ code: 'provider-error', status: 400, jobId: job }),
      }),
    )
    expect(JSON.stringify([sentryCaptureExceptionMock.mock.calls, await history()])).not.toContain(
      'private request content',
    )
  })
  it('raises a platform alarm when Decisions rejects the credential without a cause', async () => {
    const { id, request, caseId } = await setup(true, 'openai')
    const job = await requestEvalRun(await loadEvalJobActor(id), {
      ...request,
      pilotCaseId: caseId,
    })
    sentryCaptureMessageMock.mockClear()
    await processEvalJob(job, {
      checkCap: async () => null,
      decide: async () => {
        throw new StructuredDecisionError('provider-error', 'denied', 401)
      },
    })
    expect(sentryCaptureMessageMock).toHaveBeenCalledWith(
      'model_provider_alarm',
      expect.objectContaining({
        fingerprint: ['model_provider_alarm', 'provider-rejected', 'openai'],
        extra: { service: 'eval', status: 401 },
      }),
    )
  })
  it('refuses a pilot with no frozen predicates before persisting the request', async () => {
    const { id, request } = await setup(false, 'openai')
    const pilotCaseId = await addEvalCase(await loadEvalJobActor(id), {
      evalSetId: request.evalSetId,
      source: { kind: 'custom', title: 'title', body: 'body' },
      required: true,
      priority: 'medium',
      expectedLabels: ['private'],
    })
    await expect(
      requestEvalRun(await loadEvalJobActor(id), { ...request, pilotCaseId }),
    ).rejects.toMatchObject({
      status: 400,
    })
  })

  it('uses one Decisions request for a pilot and never submits a JSON batch', async () => {
    const { id, caseId, request, history, postId } = await setup(false, 'openai')
    const before = await productionEffects(postId)
    const job = await requestEvalRun(await loadEvalJobActor(id), {
      ...request,
      pilotCaseId: caseId,
    })
    const decide = decisions()
    const submit = vi.fn<() => Promise<string>>()
    await processEvalJob(job, { decide, submit, checkCap: async () => null })
    expect(submit).not.toHaveBeenCalled()
    expect(decide).toHaveBeenCalledExactlyOnceWith(
      'gpt-6-luna',
      expect.objectContaining({ questions: [expect.objectContaining({ id: 'a', type: 'noul' })] }),
    )
    const { run, attempts } = await history()
    expect(run.is_production_equivalent).toBe(true)
    expect(run.arms).toMatchObject([{ is_production_equivalent: true, provider_batch_ids: [] }])
    expect(attempts).toMatchObject([
      { is_production_equivalent: true, candidate_scores: { a: 0.9 }, passed: true },
    ])
    expect(await productionEffects(postId)).toEqual(before)
  })

  it.each([3, 5])(
    'runs all %i attempts when a required medium case keeps passing',
    async attempts => {
      const { id, request, history } = await setup(false, 'openai', true)
      const job = await requestEvalRun(await loadEvalJobActor(id), { ...request, attempts })
      const decide = decisions()
      const checkCap = async () => null
      await processEvalJob(job, { decide, checkCap })
      await processEvalJob(job, { decide, checkCap })
      expect(decide).toHaveBeenCalledTimes(attempts)
      const stored = await history()
      expect(stored.attempts).toHaveLength(attempts)
      expect(stored.attempts.every(a => a.passed)).toBe(true)
    },
  )

  it('continues a split verdict without a batch receipt and rechecks spend for each call', async () => {
    const { id, request, history } = await setup(false, 'openai')
    const job = await requestEvalRun(await loadEvalJobActor(id), { ...request, attempts: 3 })
    const decide = decisions().mockResolvedValueOnce({
      result: { ...response('openai'), output: { scores: [{ key: 'a', probability: 0.1 }] } },
    })
    const checkCap = vi.fn<() => Promise<null>>(async () => null)
    await processEvalJob(job, { decide, checkCap })
    expect(decide).toHaveBeenCalledTimes(2)
    await processEvalJob(job, { decide, checkCap })
    expect(checkCap).toHaveBeenCalledTimes(3)
    expect((await history()).attempts.map(a => a.passed)).toEqual([true, true, false])
  })

  it('uses a smaller configured Decisions page and resumes without repeating a call', async () => {
    const { id, request, history } = await setup(false, 'openai')
    const job = await requestEvalRun(await loadEvalJobActor(id), { ...request, attempts: 3 })
    const decide = decisions()
    const restore = overrideDynamicConfigFieldsForTest(evalConfig, { decisions_page_size: 1 })
    try {
      const deps = { decide, checkCap: async () => null }
      await processEvalJob(job, deps)
      expect(decide).toHaveBeenCalledOnce()
      await processEvalJob(job, deps)
      expect(decide).toHaveBeenCalledTimes(2)
      expect((await history()).attempts).toHaveLength(2)
    } finally {
      restore()
    }
  })

  it('stops synchronous calls as soon as the verdict is decided in round two', async () => {
    const { id, request, history } = await setup(false, 'openai')
    const job = await requestEvalRun(await loadEvalJobActor(id), { ...request, attempts: 5 })
    const decide = decisions()
    const checkCap = async () => null
    await processEvalJob(job, { decide, checkCap })
    await processEvalJob(job, { decide, checkCap })
    expect(decide).toHaveBeenCalledTimes(3)
    expect((await history()).attempts).toHaveLength(3)
  })

  it('resumes a page without repeating finished Decisions requests', async () => {
    const { id, request, history } = await setup(false, 'openai')
    for (const title of ['A', 'B', 'C', 'D']) {
      await addEvalCase(await loadEvalJobActor(id), {
        evalSetId: request.evalSetId,
        source: { kind: 'custom', title, body: 'text' },
        required: false,
        priority: 'medium',
        expectedLabels: ['a'],
        candidates: [{ key: 'a', title, body: 'Question?' }],
      })
    }
    const job = await requestEvalRun(await loadEvalJobActor(id), { ...request, attempts: 3 })
    const decide = decisions()
    const checkCap = async () => null
    await processEvalJob(job, { decide, checkCap })
    expect(decide).toHaveBeenCalledTimes(8)
    const next = await readEnqueuedJob(background, { id: `evals.run__${job}__1` })
    expect(next.data).toEqual({ evalJobId: job })
    expect(next.opts.ordering).toMatchObject({ key: 'evals', concurrency: 1 })
    await processEvalJob(job, { decide, checkCap })
    expect(decide).toHaveBeenCalledTimes(10)
    expect((await history()).run.status).toBe('completed')
  })

  it('scores both Decisions arms synchronously as production-equivalent', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(geminiConfig, { enabled: true }))
    const { id, request, history, classifierId } = await setup(false, 'gemini')
    const second = await createEvalPrompt(classifierId, 'openai')
    const job = await requestEvalRun(await loadEvalJobActor(id), {
      ...request,
      promptVersionIds: [...request.promptVersionIds, second],
      attempts: 3,
    })
    const decide = decisions()
    const checkCap = async () => null
    await processEvalJob(job, { checkCap, decide })
    await processEvalJob(job, { checkCap, decide })
    expect(decide).toHaveBeenCalledTimes(4)
    const { run, attempts } = await history()
    expect(run.arms).toMatchObject([
      { provider: 'gemini', is_production_equivalent: true },
      { provider: 'openai', is_production_equivalent: true },
    ])
    expect(run.is_production_equivalent).toBe(true)
    expect(attempts).toHaveLength(2)
    expect(attempts.every(a => a.passed && a.is_production_equivalent)).toBe(true)
  })

  it('never resends an ambiguous synchronous attempt and stops when spend is refused', async () => {
    const { id, request, history } = await setup(false, 'openai')
    const job = await requestEvalRun(await loadEvalJobActor(id), { ...request, attempts: 3 })
    const claim = (await claimEvalJob(job))!
    claim.progress.phase = 'submitting'
    await checkpointEvalJob(claim, 0)
    const decide = decisions()
    await processEvalJob(job, {
      decide,
      checkCap: async () => ({
        reason: 'cap_exceeded',
        totalMicrounits: 2,
        dailyCapMicrounits: 1,
        day: '2026-12-01',
      }),
    })
    expect(decide).not.toHaveBeenCalled()
    expect((await history()).attempts.map(a => a.error_kind)).toEqual(['spend_cap', 'provider'])
  })
})

import { loadTestEvalActor } from '@voucha/test-helpers/entities/eval-actor'
import { geminiConfig } from '@services/ai-usage/gemini-config'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { evalVertex } from '@voucha/test-helpers/gemini-eval'
import { setupBatch as setup } from '@voucha/test-helpers/entities/eval-worker'
import { makeEvalDue, retireEvalPrompt } from '../../test-helpers/data-stores/psql/eval-runner.mts'
import { requestEvalRun, processEvalJob } from './index.mts'

describe('Gemini evals', () => {
  it('fails a disabled Gemini pilot before calling the provider', async () => {
    const { id, request, caseId, history } = await setup(true, 'gemini')
    const job = await requestEvalRun(await loadTestEvalActor(id), {
      ...request,
      pilotCaseId: caseId,
    })
    onTestFinished(overrideDynamicConfigFieldsForTest(geminiConfig, { enabled: false }))
    const pilot = vi.fn<() => Promise<never>>().mockRejectedValue(new Error('unexpected call'))
    await processEvalJob(job, { checkCap: async () => null, pilot })
    expect(pilot).not.toHaveBeenCalled()
    const { run, attempts } = await history()
    expect(run.status).toBe('failed')
    expect(attempts).toMatchObject([{ passed: null, error_kind: 'provider' }])
  })

  it('calls Vertex once for a Gemini pilot and records its usage on replay', async () => {
    const { id, request, caseId, history } = await setup(true, 'gemini')
    const { answer } = evalVertex()
    const job = await requestEvalRun(await loadTestEvalActor(id), {
      ...request,
      pilotCaseId: caseId,
    })
    await processEvalJob(job, { checkCap: async () => null })
    await processEvalJob(job)
    expect(answer).toHaveBeenCalledExactlyOnceWith()
    const { run, attempts } = await history()
    expect(run.arms).toMatchObject([
      { provider: 'gemini', model: 'gemini-3.5-flash', provider_batch_ids: [] },
    ])
    expect(attempts).toMatchObject([{ passed: true }])
  })

  it('reconciles a billed invalid Gemini answer and sends only the remaining attempt', async () => {
    const { id, request, history, caseId } = await setup(false, 'gemini')
    const { answer } = evalVertex(true)
    const job = await requestEvalRun(await loadTestEvalActor(id), { ...request, attempts: 3 })
    const checkCap = vi.fn<() => Promise<null>>(async () => null)
    await processEvalJob(job, { checkCap })
    await makeEvalDue(job)
    await processEvalJob(job)
    await processEvalJob(job, { checkCap })
    await makeEvalDue(job)
    await processEvalJob(job)
    expect(answer.mock.calls.flat()).toEqual([1, 2, 3].map(n => `${caseId}_${n}`))
    expect(checkCap).toHaveBeenCalledTimes(2)
    const { run, attempts } = await history()
    expect(new Set(run.arms[0]!.provider_batch_ids).size).toBe(2)
    expect(attempts).toMatchObject([
      { passed: true },
      { error_kind: 'invalid_output' },
      { passed: true },
    ])
  })

  it('drains paid Vertex rows after prompt retirement without retaining their content', async () => {
    const { id, request, history } = await setup(true, 'gemini')
    const { answer } = evalVertex()
    const job = await requestEvalRun(await loadTestEvalActor(id), { ...request, attempts: 3 })
    await processEvalJob(job, { checkCap: async () => null })
    await retireEvalPrompt(request.promptVersionIds[0]!)
    await makeEvalDue(job)
    await processEvalJob(job)
    expect(answer).toHaveBeenCalledTimes(2)
    const { run, attempts } = await history()
    expect(run.status).toBe('cancelled')
    expect(Number(run.agent_cost_microunits)).toBeGreaterThan(0)
    expect(attempts).toHaveLength(2)
    expect(attempts.every(a => a.raw_output === null && a.error_kind === 'cancelled')).toBe(true)
  })

  it('recovers a lost submission and retries a missing shard without resubmitting', async () => {
    const { id, request, history } = await setup(true, 'gemini')
    let missing = true
    const { answer } = evalVertex(false, (response, url, method) => {
      if (method === 'POST' && url.pathname.endsWith('/batchPredictionJobs'))
        throw new Error('lost response')
      if (missing && url.searchParams.has('generation')) {
        missing = false
        return new Response(null, { status: 404 })
      }
      return response
    })
    const job = await requestEvalRun(await loadTestEvalActor(id), { ...request, attempts: 3 })
    await processEvalJob(job, { checkCap: async () => null })
    await makeEvalDue(job)
    await expect(processEvalJob(job)).rejects.toMatchObject({ status: 404 })
    await makeEvalDue(job)
    await processEvalJob(job)
    expect(answer).toHaveBeenCalledTimes(2)
    const { run, attempts } = await history()
    expect(run.status).toBe('completed')
    expect(run.arms[0]!.provider_batch_ids).toHaveLength(1)
    expect(attempts).toMatchObject([{ passed: true }, { passed: true }])
  })
})

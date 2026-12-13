import { recordAiUsage } from '@services/ai-usage/record'
import {
  countTestAiUsageRows,
  readTestAiUsageResponseKey,
} from '@voucha/test-helpers/entities/ai-usage-rollups'
import { setup, response } from '@voucha/test-helpers/entities/eval-worker'
import { makeEvalDue } from '../../test-helpers/data-stores/psql/eval-runner.mts'
import { describe, expect, it, vi } from 'vitest'
import { processEvalJob, requestEvalRun } from './index.mts'
import type { runEvalDecision } from './decisions.mts'

describe('synchronous usage recovery', () => {
  it.each(['openai', 'anthropic'] as const)(
    'recovers a paid %s pilot after a failed usage write',
    async provider => {
      const { id, caseId, request, history } = await setup(true, provider)
      const job = await requestEvalRun(id, { ...request, pilotCaseId: caseId })
      const paid = response(provider)
      const decide = vi.fn<typeof runEvalDecision>().mockResolvedValue({ result: paid })
      const pilot = vi.fn<() => Promise<typeof paid>>().mockResolvedValue(paid)
      const recordUsage = vi
        .fn<typeof recordAiUsage>(recordAiUsage)
        .mockRejectedValueOnce(new Error('ledger unavailable'))
      const checkCap = vi.fn<() => Promise<null>>(async () => null)
      const deps = { decide, pilot, checkCap, recordUsage }
      await expect(processEvalJob(job, deps)).rejects.toThrow('ledger unavailable')
      expect(await readTestAiUsageResponseKey(paid.responseId)).toBeNull()
      await makeEvalDue(job)
      await processEvalJob(job, deps)
      expect(checkCap).toHaveBeenCalledOnce()
      expect(decide.mock.calls.length + pilot.mock.calls.length).toBe(1)
      expect(recordUsage).toHaveBeenCalledTimes(2)
      expect(recordUsage.mock.calls[1]).toEqual(recordUsage.mock.calls[0])
      const key = await readTestAiUsageResponseKey(paid.responseId)
      expect(await countTestAiUsageRows([key!.ai_usage_record_id])).toBe(1)
      const { run, attempts } = await history()
      expect(run.status).toBe('completed')
      expect(Number(run.agent_cost_microunits)).toBeGreaterThan(0)
      expect(attempts).toMatchObject([
        { passed: true, raw_output: paid.output, candidate_scores: { a: 0.9 } },
      ])
    },
  )

  it('resumes a full Decisions run at the next ordinal after recovering paid scores', async () => {
    const { id, request, history } = await setup(true, 'openai')
    const job = await requestEvalRun(id, { ...request, attempts: 3 })
    const paid = response('openai')
    const decide = vi
      .fn<typeof runEvalDecision>()
      .mockResolvedValueOnce({ result: paid })
      .mockImplementation(async () => ({
        result: { ...response('openai'), output: { scores: [{ key: 'a', probability: 0.8 }] } },
      }))
    const recordUsage = vi
      .fn<typeof recordAiUsage>(recordAiUsage)
      .mockRejectedValueOnce(new Error('ledger unavailable'))
    const deps = { decide, recordUsage, checkCap: async () => null }
    await expect(processEvalJob(job, deps)).rejects.toThrow('ledger unavailable')
    await makeEvalDue(job)
    await processEvalJob(job, deps)
    expect(decide).toHaveBeenCalledTimes(2)
    expect(await readTestAiUsageResponseKey(paid.responseId)).not.toBeNull()
    const { run, attempts } = await history()
    expect(run.status).toBe('completed')
    expect(attempts).toMatchObject([
      { attempt_number: 2, candidate_scores: { a: 0.8 } },
      { attempt_number: 1, raw_output: paid.output, candidate_scores: { a: 0.9 } },
    ])
  })

  it('preserves usage when the received scores fail grading', async () => {
    const { id, caseId, request, history } = await setup(true, 'openai')
    const job = await requestEvalRun(id, { ...request, pilotCaseId: caseId })
    const paid = response('openai')
    await processEvalJob(job, {
      decide: async () => ({ result: { ...paid, output: { scores: [] } } }),
      checkCap: async () => null,
    })
    expect(await readTestAiUsageResponseKey(paid.responseId)).not.toBeNull()
    expect((await history()).attempts).toMatchObject([
      { error_kind: 'invalid_output', raw_output: null },
    ])
  })

  it('replays a billed invalid answer after a lost ledger acknowledgement before checking spend again', async () => {
    const { id, request, history } = await setup(true, 'openai')
    const job = await requestEvalRun(id, { ...request, attempts: 3 })
    const paid = response('openai')
    const decide = vi
      .fn<typeof runEvalDecision>()
      .mockResolvedValueOnce({ error: 'invalid_output', billed: paid })
      .mockImplementation(async () => ({ result: response('openai') }))
    const recordUsage = vi
      .fn<typeof recordAiUsage>(recordAiUsage)
      .mockImplementationOnce(async options => {
        await recordAiUsage(options)
        throw new Error('lost acknowledgement')
      })
    const checkCap = vi.fn<() => Promise<null>>(async () => null)
    const deps = { decide, checkCap, recordUsage }
    await expect(processEvalJob(job, deps)).rejects.toThrow('lost acknowledgement')
    const key = await readTestAiUsageResponseKey(paid.responseId)
    expect(key).not.toBeNull()
    await makeEvalDue(job)
    await processEvalJob(job, deps)
    expect(recordUsage.mock.invocationCallOrder[1]).toBeLessThan(
      checkCap.mock.invocationCallOrder[1]!,
    )
    expect(await readTestAiUsageResponseKey(paid.responseId)).toEqual(key)
    await processEvalJob(job, deps)
    expect(decide).toHaveBeenCalledTimes(3)
    const { attempts } = await history()
    expect(attempts).toHaveLength(3)
    expect(attempts.find(a => a.attempt_number === 1)).toMatchObject({
      error_kind: 'invalid_output',
      raw_output: null,
    })
  })
})

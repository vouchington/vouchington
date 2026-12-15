import { randomUUID } from 'node:crypto'
import { countAiUsageRecordsForAgent } from '@voucha/test-helpers'
import { deleteUser } from '../users/delete.mts'
import { evalConfig } from '@services/evals/config'
import { listDueEvalJobs } from '@services/evals/job-store'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { ageEvalJob } from '../../test-helpers/data-stores/psql/eval-job-expiry.mts'
import { recordAiUsage } from '@services/ai-usage/record'
import {
  setup,
  response,
  storyResponse,
  setupBatch,
} from '@voucha/test-helpers/entities/eval-worker'
import { makeEvalDue } from '../../test-helpers/data-stores/psql/eval-runner.mts'
import { describe, expect, it, vi } from 'vitest'
import { processEvalJob, requestEvalRun } from './index.mts'
import type { Dependencies } from './dispatch.mts'
import type { runEvalDecision } from './decisions.mts'

describe('batch usage recovery', () => {
  it('posts both charges without polling a completed receipt again after a write failure', async () => {
    const { id, request, history } = await setupBatch()
    const job = await requestEvalRun(id, { ...request, attempts: 3 })
    const submit = vi.fn<NonNullable<Dependencies['submit']>>(async () => 'batch-1')
    const paid = storyResponse()
    const poll = vi.fn<NonNullable<Dependencies['poll']>>(
      async (_, _receipt, items) => new Map(items.map(item => [item.id, { result: paid }])),
    )
    const agentSlug = `eval-test-${randomUUID()}`
    const recordUsage = vi.fn<typeof recordAiUsage>(async (entry, query) => {
      await recordAiUsage({ ...entry, agentSlug }, query)
      if (recordUsage.mock.calls.length === 2) throw new Error('second write failed')
    })
    const deps = { submit, poll, recordUsage, checkCap: async () => null }
    await processEvalJob(job, deps)
    await makeEvalDue(job)
    await expect(processEvalJob(job, deps)).rejects.toThrow('second write failed')
    expect(await countAiUsageRecordsForAgent(agentSlug)).toBe(0)
    await makeEvalDue(job)
    await processEvalJob(job, deps)
    expect(submit).toHaveBeenCalledOnce()
    expect(poll).toHaveBeenCalledOnce()
    expect(await countAiUsageRecordsForAgent(agentSlug)).toBe(2)
    expect((await history()).run.status).toBe('completed')
  })
})

describe('synchronous usage recovery', () => {
  it('records incurred spend even when deletion removes the job during the call', async () => {
    const { admin, request, caseId } = await setup(true, 'openai')
    const job = await requestEvalRun(admin.id, { ...request, pilotCaseId: caseId })
    const paid = response('openai')
    const recordUsage = vi.fn<typeof recordAiUsage>(recordAiUsage)
    await processEvalJob(job, {
      recordUsage,
      checkCap: async () => null,
      decide: async () => {
        await deleteUser(admin, admin)
        return { result: paid }
      },
    })
    expect(recordUsage).toHaveBeenCalledOnce()
  })

  it('recovers unposted usage during a rollout pause after normal cleanup age', async () => {
    const { id, request, history, caseId } = await setup(true, 'openai')
    const job = await requestEvalRun(id, { ...request, pilotCaseId: caseId })
    const paid = response('openai')
    const decide = vi.fn<typeof runEvalDecision>().mockResolvedValue({ result: paid })
    const recordUsage = vi
      .fn<typeof recordAiUsage>(recordAiUsage)
      .mockRejectedValueOnce(new Error('unavailable'))
    const deps = { decide, recordUsage, checkCap: async () => null }
    await expect(processEvalJob(job, deps)).rejects.toThrow('unavailable')
    const expired = await ageEvalJob(job)
    const restore = overrideDynamicConfigFieldsForTest(evalConfig, {
      admin_enabled: false,
    })
    try {
      await listDueEvalJobs(25)
      await processEvalJob(expired, deps)
    } finally {
      restore()
    }
    expect(decide).toHaveBeenCalledOnce()
    expect(recordUsage.mock.calls[1]?.[0]).toMatchObject({ usage: paid.usage })
    const { run, attempts } = await history()
    expect(run.status).toBe('cancelled')
    expect(attempts).toMatchObject([{ passed: true, raw_output: paid.output }])
  })

  it.each(['openai', 'anthropic'] as const)(
    'recovers a paid %s pilot after a failed usage write',
    async provider => {
      const { id, caseId, request, history } =
        provider === 'openai' ? await setup(true, provider) : await setupBatch()
      const job = await requestEvalRun(id, { ...request, pilotCaseId: caseId })
      const paid = provider === 'openai' ? response(provider) : storyResponse()
      const decide = vi.fn<typeof runEvalDecision>().mockResolvedValue({ result: paid })
      const pilot = vi.fn<() => Promise<typeof paid>>().mockResolvedValue(paid)
      const recordUsage = vi
        .fn<typeof recordAiUsage>(recordAiUsage)
        .mockRejectedValueOnce(new Error('ledger unavailable'))
      const checkCap = vi.fn<() => Promise<null>>(async () => null)
      const deps = { decide, pilot, checkCap, recordUsage }
      await expect(processEvalJob(job, deps)).rejects.toThrow('ledger unavailable')
      expect(recordUsage).toHaveBeenCalledOnce()
      await makeEvalDue(job)
      await processEvalJob(job, deps)
      expect(checkCap).toHaveBeenCalledOnce()
      expect(decide.mock.calls.length + pilot.mock.calls.length).toBe(1)
      expect(recordUsage).toHaveBeenCalledTimes(2)
      expect(recordUsage.mock.calls[1]?.[0]).toEqual(recordUsage.mock.calls[0]?.[0])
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
    expect(recordUsage.mock.calls[1]?.[0]).toMatchObject({ usage: paid.usage })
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
    const recordUsage = vi.fn<typeof recordAiUsage>(recordAiUsage)
    await processEvalJob(job, {
      recordUsage,
      decide: async () => ({ result: { ...paid, output: { scores: [] } } }),
      checkCap: async () => null,
    })
    expect(recordUsage).toHaveBeenCalledOnce()
    expect((await history()).attempts).toMatchObject([
      { error_kind: 'invalid_output', raw_output: null },
    ])
  })

  it('rolls back a failed usage transaction and recovers before checking spend again', async () => {
    const { id, request, history } = await setup(true, 'openai')
    const job = await requestEvalRun(id, { ...request, attempts: 3 })
    const paid = response('openai')
    const decide = vi
      .fn<typeof runEvalDecision>()
      .mockResolvedValueOnce({ error: 'invalid_output', billed: paid })
      .mockImplementation(async () => ({ result: response('openai') }))
    const agentSlug = `eval-test-${randomUUID()}`
    const recordUsage = vi
      .fn<typeof recordAiUsage>(recordAiUsage)
      .mockImplementationOnce(async (options, query) => {
        await recordAiUsage({ ...options, agentSlug }, query)
        throw new Error('lost acknowledgement')
      })
      .mockImplementationOnce((options, query) => recordAiUsage({ ...options, agentSlug }, query))
    const checkCap = vi.fn<() => Promise<null>>(async () => null)
    const deps = { decide, checkCap, recordUsage }
    await expect(processEvalJob(job, deps)).rejects.toThrow('lost acknowledgement')
    expect(await countAiUsageRecordsForAgent(agentSlug)).toBe(0)
    await makeEvalDue(job)
    await processEvalJob(job, deps)
    expect(recordUsage.mock.invocationCallOrder[1]).toBeLessThan(
      checkCap.mock.invocationCallOrder[1]!,
    )
    expect(await countAiUsageRecordsForAgent(agentSlug)).toBe(1)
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

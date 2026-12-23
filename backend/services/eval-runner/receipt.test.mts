import { loadEvalJobActor } from '@services/evals/authorization'
import { checkpointPaidAttempt } from './usage.mts'
import { rejectQuery, rejectPostgresWriteForTest } from '@voucha/test-helpers/injected-failures'
import { claimEvalJob, listDueEvalJobs, checkpointEvalJob } from '@services/evals/job-store'
import { ageEvalJob } from '../../test-helpers/data-stores/psql/eval-job-expiry.mts'
import { randomUUID } from 'node:crypto'
import { countAiUsageRecordsForAgent } from '@voucha/test-helpers'
import { recordAiUsage } from '@services/ai-usage/record'
import {
  setup,
  response,
  setupBatch,
  storyResponse,
} from '@voucha/test-helpers/entities/eval-worker'
import { makeEvalDue } from '../../test-helpers/data-stores/psql/eval-runner.mts'
import { assert, describe, expect, it, vi } from 'vitest'
import { processEvalJob, requestEvalRun } from './index.mts'
import type { Dependencies } from './dispatch.mts'
import { deleteUserForTest } from '@voucha/test-helpers/services/users/delete-test-support'

describe('batch usage recovery', () => {
  async function pollAfterDeletion(recordUsage: typeof recordAiUsage) {
    const { admin, request } = await setupBatch()
    const job = await requestEvalRun(admin, { ...request, attempts: 3 })
    await processEvalJob(job, { submit: async () => 'paid', checkCap: async () => null })
    await makeEvalDue(job)
    await processEvalJob(job, {
      poll: async (_, _receipt, items) => {
        await deleteUserForTest(admin, admin)
        return new Map(items.map(item => [item.id, { result: storyResponse() }]))
      },
      recordUsage,
    })
  }

  it('records the entire receipt when deletion removes the job during polling', async () => {
    const agentSlug = `eval-test-${randomUUID()}`
    await pollAfterDeletion((entry, query) => recordAiUsage({ ...entry, agentSlug }, query))
    expect(await countAiUsageRecordsForAgent(agentSlug)).toBe(2)
  })

  it('rolls back the deleted requester’s entire receipt when the second insert fails', async () => {
    const agentSlug = `eval-test-${randomUUID()}`
    let inserts = 0
    const recordUsage: typeof recordAiUsage = (entry, query) => {
      assert.isDefined(query)
      return recordAiUsage(
        { ...entry, agentSlug },
        rejectQuery(
          query,
          statement => statement.includes('/* recordAiUsage */') && ++inserts === 2,
          'second insert failed',
        ),
      )
    }
    await expect(pollAfterDeletion(recordUsage)).rejects.toThrow('second insert failed')
    expect(await countAiUsageRecordsForAgent(agentSlug)).toBe(0)
  })

  it('posts both charges without polling a completed receipt again after a write failure', async () => {
    const { id, request, history } = await setupBatch()
    const job = await requestEvalRun(await loadEvalJobActor(id), { ...request, attempts: 3 })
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

describe('paid eval checkpoints', () => {
  it('posts a synchronous result even when its first checkpoint fails', async () => {
    const { id, request, caseId } = await setup(true, 'openai')
    const job = await requestEvalRun(await loadEvalJobActor(id), {
      ...request,
      pilotCaseId: caseId,
    })
    const agentSlug = `eval-test-${randomUUID()}`
    const decide = vi.fn<NonNullable<Dependencies['decide']>>(async () => ({
      result: response('openai'),
    }))
    const deps = {
      decide,
      checkCap: async () => null,
      recordUsage: ((entry, query) =>
        recordAiUsage({ ...entry, agentSlug }, query)) satisfies typeof recordAiUsage,
    }
    const restore = rejectPostgresWriteForTest(
      '/* checkpointEvalJob',
      new Error('checkpoint failed'),
      values => values[0] === job && String(values[2]).includes('pendingUsage'),
    )
    try {
      await expect(processEvalJob(job, deps)).rejects.toThrow('checkpoint failed')
    } finally {
      restore()
    }
    expect(await countAiUsageRecordsForAgent(agentSlug)).toBe(1)
    await makeEvalDue(job)
    await processEvalJob(job, deps)
    expect(decide).toHaveBeenCalledOnce()
    expect(await countAiUsageRecordsForAgent(agentSlug)).toBe(1)
  })

  async function judgeAfterCleanup() {
    const { id, request } = await setupBatch()
    const job = await requestEvalRun(await loadEvalJobActor(id), { ...request, attempts: 3 })
    const expired = await ageEvalJob(job)
    const claim = (await claimEvalJob(expired))!
    await listDueEvalJobs(25)
    const { model, provider, transport, serviceTier, usage } = storyResponse()
    const bill = {
      model,
      provider,
      transport,
      serviceTier,
      usage,
      receivedAt: new Date().toISOString(),
      agentSlug: 'eval-judge' as const,
    }
    const progress = { ...claim.progress, pendingUsage: [bill] }
    return { job: { ...claim, progress }, usage, agentSlug: `eval-test-${randomUUID()}` }
  }

  it('commits the synchronous judge charge before settling after job cleanup', async () => {
    const { job, usage, agentSlug } = await judgeAfterCleanup()
    const record: typeof recordAiUsage = (entry, query) => {
      expect(entry).toMatchObject({ agentSlug: 'eval-judge', usage })
      return recordAiUsage({ ...entry, agentSlug }, query)
    }
    const settle = vi.fn<() => Promise<void>>(async () => {
      expect(await countAiUsageRecordsForAgent(agentSlug)).toBe(1)
    })
    expect(await checkpointPaidAttempt(job, 'synchronous', record, settle)).toBe(false)
    expect(settle).toHaveBeenCalledOnce()
  })

  it('leaves judge recovery unsettled when the charge insert fails after job cleanup', async () => {
    const { job, agentSlug } = await judgeAfterCleanup()
    const record: typeof recordAiUsage = (entry, query) => {
      assert.isDefined(query)
      return recordAiUsage(
        { ...entry, agentSlug },
        rejectQuery(
          query,
          statement => statement.includes('/* recordAiUsage */'),
          'judge insert failed',
        ),
      )
    }
    const settle = vi.fn<() => Promise<void>>()
    await expect(checkpointPaidAttempt(job, 'synchronous', record, settle)).rejects.toThrow(
      'judge insert failed',
    )
    expect(settle).not.toHaveBeenCalled()
    expect(await countAiUsageRecordsForAgent(agentSlug)).toBe(0)
  })

  it('keeps expired cancellation history publishable after the final receipt clears', async () => {
    const { id, request, history } = await setupBatch()
    const job = await requestEvalRun(await loadEvalJobActor(id), { ...request, attempts: 3 })
    await processEvalJob(job, { submit: async () => 'paid', checkCap: async () => null })
    const expired = await ageEvalJob(job)
    const claim = (await claimEvalJob(expired))!
    const progress = { ...claim.progress, pending: {}, refusal: 'Eval deadline exceeded' }
    await checkpointEvalJob({ ...claim, progress }, 0)
    expect(await listDueEvalJobs(25)).toContain(expired)
    await processEvalJob(expired)
    expect((await history()).run.status).toBe('cancelled')
  })
})

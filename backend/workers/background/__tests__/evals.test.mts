import { loadTestEvalActor } from '@voucha/test-helpers/entities/eval-actor'
import * as deletion from '@services/evals/deletion'
import { randomUUID } from 'node:crypto'
import {
  enqueueEvalExpiry,
  enqueueEvalRepair,
  enqueueEvalJob,
  enqueueEvalReconciliation,
} from '@queues/background/enqueues/evals'
import { background } from '@queues/background/queues'
import { processEvalJob, requestEvalRun } from '@services/eval-runner'
import { addEvalCase, listEvalRuns, listEvalAttempts } from '@services/evals'
import { createEvalSet } from '@services/evals/sets'
import { moderatorEvalsConfig } from '@services/evals/moderator-evals-config'
import { evalConfig } from '@services/evals/config'
import { claimEvalJob, checkpointEvalJob } from '@services/evals/job-store'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createTestUser, readAllQueueJobs, readEnqueuedJob } from '@voucha/test-helpers'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { createClassifierFixtureData } from '../../../test-helpers/data-stores/psql/classifier-fixture-data.mts'
import {
  ageEvalJob,
  prioritizeEvalJob,
} from '../../../test-helpers/data-stores/psql/eval-job-expiry.mts'
import { createEvalPrompt } from '../../../test-helpers/data-stores/psql/eval-runner.mts'
import { removeEvalSet } from '../../../test-helpers/data-stores/psql/eval-runs.mts'
import { createBackgroundProcessor } from '../processors.mts'
import { evalHandlers } from '../processors/evals.mts'
import { buildHandlerMap } from '../processors/handler-map.mts'

async function pendingPilot(enqueue: (id: string) => Promise<void> = async () => {}) {
  onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true }))
  const admin = await createTestUser({ administrator: true })
  const { classifierId } = await createClassifierFixtureData()
  const promptVersionId = await createEvalPrompt(classifierId, 'openai')
  const evalSetId = await createEvalSet(admin, {
    classifierId,
    communityId: null,
    graderKind: 'classifier',
  })
  onTestFinished(async () => {
    await removeEvalSet(evalSetId)
  })
  const caseId = await addEvalCase(admin, {
    evalSetId,
    source: { kind: 'custom', title: 'Test', body: 'Frozen text' },
    expectedLabels: ['yes'],
    candidates: [{ key: 'yes', title: 'Frozen', body: 'Is this frozen text?' }],
    priority: 'high',
    required: true,
  })
  const evalJobId = await requestEvalRun(
    admin,
    {
      evalSetId,
      promptVersionIds: [promptVersionId],
      pilotCaseId: caseId,
    },
    enqueue,
  )
  return { actor: admin.id, evalSetId, caseId, promptVersionId, evalJobId }
}

describe('eval background work', () => {
  const handlers = buildHandlerMap(evalHandlers, ['evals'])
  const process = createBackgroundProcessor(handlers)

  it('collapses duplicate admissions and delivers only the request ID on its own lane', async () => {
    const evalJobId = randomUUID()
    await enqueueEvalJob(evalJobId)
    await enqueueEvalJob(evalJobId)
    const jobs = (await readAllQueueJobs(background)).filter(
      job =>
        job.name === 'evals.run' && (job.data as { evalJobId: string }).evalJobId === evalJobId,
    )
    expect(jobs).toHaveLength(1)
    const job = jobs[0]!
    expect(job.data).toEqual({ evalJobId })
    expect(job.opts).toMatchObject({
      priority: 10,
      attempts: 1,
      ordering: { key: 'evals', concurrency: 1 },
      removeOnComplete: true,
      removeOnFail: true,
    })
    await expect(process(job)).resolves.toBeUndefined()
  })

  it('prunes independently while source repair has another page', async () => {
    const job = await readEnqueuedJob(background, await enqueueEvalExpiry())
    expect(job.name).toBe('evals.expireCases')
    expect(job.opts.ordering).toMatchObject({ key: 'evals:expiry' })
    const repairJob = await readEnqueuedJob(background, await enqueueEvalRepair())
    expect(repairJob.name).toBe('evals.repairSources')
    expect(repairJob.opts.ordering).toMatchObject({ key: 'evals:repair' })
    // Exercise both jobs without sweeping unrelated fixtures in the shared database.
    const repair = vi.spyOn(deletion, 'repairEvalCaseSources').mockResolvedValue(randomUUID())
    const prune = vi.spyOn(deletion, 'expireEvalCases').mockResolvedValue(0)
    onTestFinished(() => {
      repair.mockRestore()
      prune.mockRestore()
    })
    await process(repairJob)
    expect(repair).toHaveBeenCalledOnce()
    expect(prune).not.toHaveBeenCalled()
    await process(job)
    expect(repair).toHaveBeenCalledOnce()
    expect(prune).toHaveBeenCalledOnce()
  })

  it('returns the durable ID on enqueue failure and recovers the same request', async () => {
    const enqueue = vi
      .fn<(id: string) => Promise<void>>()
      .mockRejectedValue(new Error('queue unavailable'))
    const { evalJobId, evalSetId } = await pendingPilot(enqueue)
    expect(enqueue).toHaveBeenCalledExactlyOnceWith(evalJobId)
    await prioritizeEvalJob(evalJobId)
    const tick = await readEnqueuedJob(background, await enqueueEvalReconciliation())
    await process(tick)
    const job = await readEnqueuedJob(background, { id: `evals.run__${evalJobId}` })
    expect(job.data).toEqual({ evalJobId })
    await removeEvalSet(evalSetId)
    await expect(process(job)).resolves.toBeUndefined()
  })

  it('leaves due requests pending while both gates are off', async () => {
    const { evalJobId } = await pendingPilot()
    await prioritizeEvalJob(evalJobId)
    const tick = await readEnqueuedJob(background, await enqueueEvalReconciliation())
    const restoreModerator = overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, {
      enabled: false,
    })
    const restore = overrideDynamicConfigFieldsForTest(evalConfig, {
      global_enabled: false,
    })
    try {
      expect(tick.opts).toMatchObject({
        priority: 100,
        ordering: { key: 'evals:dispatcher', concurrency: 1 },
      })
      // Other scopes may still have overdue paid receipts to settle.
      await process(tick)
      await expect(background.getJob(`evals.run__${evalJobId}`)).resolves.toBeFalsy()
    } finally {
      restore()
      restoreModerator()
    }
    // Replaying a completed tick only reads its dispatch receipt. Run the next sweep.
    await process(await readEnqueuedJob(background, await enqueueEvalReconciliation()))
    const job = await readEnqueuedJob(background, { id: `evals.run__${evalJobId}` })
    expect(job.data).toEqual({ evalJobId })
  })

  it('retires expired requests even with both gates off', async () => {
    const { evalJobId } = await pendingPilot()
    const expiredId = await ageEvalJob(evalJobId)
    const restore = overrideDynamicConfigFieldsForTest(evalConfig, {
      global_enabled: false,
    })
    try {
      await process(await readEnqueuedJob(background, await enqueueEvalReconciliation()))
    } finally {
      restore()
    }
    await expect(claimEvalJob(expiredId)).resolves.toBeUndefined()
  })

  it('never resubmits an interrupted pilot after the paid call checkpoint', async () => {
    const { actor, evalSetId, caseId, promptVersionId, evalJobId } = await pendingPilot()
    const job = (await claimEvalJob(evalJobId))!
    job.progress.phase = 'submitting'
    expect(await checkpointEvalJob(job, 0)).toBe(true)
    const pilot = vi
      .fn<() => Promise<never>>()
      .mockRejectedValue(new Error('unexpected second charge'))
    await processEvalJob(evalJobId, { pilot, checkCap: async () => null })
    expect(pilot).not.toHaveBeenCalled()
    const { results } = await listEvalRuns(await loadTestEvalActor(actor), evalSetId)
    expect(results).toMatchObject([{ status: 'failed' }])
    const attempts = await listEvalAttempts(await loadTestEvalActor(actor), {
      evalSetId,
      caseId,
      promptVersionId,
      runId: results[0]!.id,
    })
    expect(attempts.results).toMatchObject([{ error_kind: 'provider' }])
  })
})

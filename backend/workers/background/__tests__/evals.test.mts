import { randomUUID } from 'node:crypto'
import { enqueueEvalJob, enqueueEvalReconciliation } from '@queues/background/enqueues/evals'
import { background } from '@queues/background/queues'
import { addEvalCase, createEvalSet } from '@services/evals'
import { evalConfig } from '@services/evals/config'
import { saveEvalJob } from '@services/evals/job-store'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createTestUser, readEnqueuedJob } from '@voucha/test-helpers'
import { describe, expect, it } from 'vitest'
import { createClassifierFixtureData } from '../../../test-helpers/data-stores/psql/classifier-fixture-data.mts'
import { removeEvalSet } from '../../../test-helpers/data-stores/psql/eval-runs.mts'
import { createBackgroundProcessor } from '../processors.mts'
import { evalHandlers } from '../processors/evals.mts'
import { buildHandlerMap } from '../processors/handler-map.mts'

describe('eval background work', () => {
  const process = createBackgroundProcessor(buildHandlerMap(evalHandlers, ['evals']))

  it('delivers only the request ID on its own lane and tolerates a removed request', async () => {
    const evalJobId = randomUUID()
    await enqueueEvalJob(evalJobId)
    const job = await readEnqueuedJob(background, { id: `evals.run__${evalJobId}` })
    expect(job.data).toEqual({ evalJobId })
    expect(job.name).toBe('evals.run')
    expect(job.opts).toMatchObject({
      priority: 10,
      ordering: { key: 'evals', concurrency: 1 },
      removeOnComplete: true,
      removeOnFail: true,
    })
    await expect(process(job)).resolves.toBeUndefined()
  })

  it('recovers a missed admission and ignores delivery after set deletion', async context => {
    context.onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { admin_enabled: true }))
    const admin = await createTestUser({ administrator: true })
    const { classifierId, promptVersionId } = await createClassifierFixtureData()
    const evalSetId = await createEvalSet(admin.id, {
      classifierId,
      communityId: null,
      graderKind: 'classifier',
    })
    const caseId = await addEvalCase(admin.id, {
      evalSetId,
      source: { kind: 'custom', title: 'Test', body: 'Frozen text' },
      expectedLabels: ['yes'],
      priority: 'high',
      required: true,
    })
    const evalJobId = await saveEvalJob(admin.id, evalSetId, {
      arms: [
        {
          prompt_version_id: promptVersionId,
          model: 'example',
          provider: 'openai',
          provider_batch_ids: [],
        },
      ],
      caseIds: [caseId],
      planned: 1,
      pilot: true,
      keyId: null,
      armIndex: 0,
      round: 1,
      attempts: [],
      phase: 'ready',
    })
    const tick = await readEnqueuedJob(background, await enqueueEvalReconciliation())
    await process(tick)
    const job = await readEnqueuedJob(background, { id: `evals.run__${evalJobId}` })
    expect(job.data).toEqual({ evalJobId })
    await removeEvalSet(evalSetId)
    await expect(process(job)).resolves.toBeUndefined()
  })

  it('runs reconciliation on a separate lane and admits nothing with both gates off', async () => {
    const tick = await readEnqueuedJob(background, await enqueueEvalReconciliation())
    expect(tick.opts).toMatchObject({
      priority: 100,
      ordering: { key: 'evals:dispatcher', concurrency: 1 },
    })
    await expect(process(tick)).resolves.toEqual({ selected: 0, hasMore: false })
  })
})

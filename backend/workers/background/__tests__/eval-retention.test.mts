import { loadTestEvalActor } from '@voucha/test-helpers/entities/eval-actor'
import { getMinUuidv7ForDate } from '@modules/utils'
import type { EvalRetentionData } from '@queues/background/enqueues/evals-jobs'
import { addEvalCase, listEvalRuns, recordEvalRun } from '@services/evals'
import { evalConfig } from '@services/evals/config'
import { startEvalRunRetirement } from '@services/evals/retention'
import { DelayedError } from 'glide-mq'
import { describe, expect, it, onTestFinished } from 'vitest'
import { createClassifierFixtureData } from '../../../test-helpers/data-stores/psql/classifier-fixture-data.mts'
import { createEvalPrompt } from '../../../test-helpers/data-stores/psql/eval-runner.mts'
import {
  insertEvalSetAtId,
  removeEvalSet,
} from '../../../test-helpers/data-stores/psql/eval-runs.mts'
import { overrideDynamicConfigFieldsForTest } from '../../../test-helpers/dynamic-config.mts'
import { createTestUser } from '../../../test-helpers/entities/users.mts'
import { createExactRetentionWindow } from '../../../test-helpers/retention-window.mts'
import { processEvalRetentionSweep } from '../processors/eval-retention.mts'

async function publishTwoRuns(actorId: string, evalSetId: string, promptVersionId: string) {
  const caseId = await addEvalCase(await loadTestEvalActor(actorId), {
    evalSetId,
    source: { kind: 'custom', title: 'Retention', body: 'Example' },
    expectedLabels: ['yes'],
    priority: 'high',
    required: true,
  })
  const run = {
    eval_set_id: evalSetId,
    attempts_per_arm: 1,
    is_complete_suite: false,
    planned_cases: [{ id: caseId, priority: 'high' as const, required: true, expected_labels: [] }],
    status: 'failed' as const,
    byo_key_id: null,
    agent_cost_microunits: 0,
    judge_cost_microunits: 0,
    arms: [
      {
        prompt_version_id: promptVersionId,
        provider: 'openai' as const,
        model: 'test-model',
        is_production_equivalent: false,
        provider_batch_ids: [],
      },
    ],
  }
  const older = await recordEvalRun(await loadTestEvalActor(actorId), run, [])
  const newest = await recordEvalRun(await loadTestEvalActor(actorId), run, [])
  return { id: evalSetId, older, newest }
}

describe('eval retention worker', () => {
  it('advances to a later idle set while the earlier set still has a pending run', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true, runs_per_set: 1 }),
    )
    const actor = await createTestUser({ administrator: true })
    const { classifierId } = await createClassifierFixtureData()
    const promptVersionId = await createEvalPrompt(classifierId, 'openai')
    const { aged, now } = createExactRetentionWindow(0, 3)
    const after = getMinUuidv7ForDate(aged)
    const before = getMinUuidv7ForDate(now)
    const firstId = getMinUuidv7ForDate(new Date(aged.getTime() + 1))
    const secondId = getMinUuidv7ForDate(new Date(aged.getTime() + 2))
    onTestFinished(async () => {
      await Promise.all([removeEvalSet(firstId), removeEvalSet(secondId)])
    })
    await Promise.all([
      insertEvalSetAtId(firstId, classifierId, actor.id),
      insertEvalSetAtId(secondId, classifierId, actor.id),
    ])
    const first = await publishTwoRuns(actor.id, firstId, promptVersionId)
    const second = await publishTwoRuns(actor.id, secondId, promptVersionId)
    let checkpoint: EvalRetentionData = { after, before }
    const deliver = () =>
      processEvalRetentionSweep({
        data: checkpoint,
        async updateData(data: EvalRetentionData) {
          checkpoint = data
        },
        async moveToDelayed(at: number): Promise<never> {
          throw new DelayedError(at)
        },
      })

    await expect(deliver()).rejects.toBeInstanceOf(DelayedError)
    expect(checkpoint).toEqual({ after: first.id, before, madeProgress: true })
    expect((await listEvalRuns(actor, first.id)).results.map(result => result.id)).toEqual([
      first.newest,
    ])
    expect((await listEvalRuns(actor, second.id)).results).toHaveLength(2)

    await expect(deliver()).rejects.toBeInstanceOf(DelayedError)
    expect(checkpoint).toEqual({ after: second.id, before, madeProgress: true })
    expect(await startEvalRunRetirement(first.id)).toBe(first.older)
    expect((await listEvalRuns(actor, second.id)).results.map(result => result.id)).toEqual([
      second.newest,
    ])

    await expect(deliver()).rejects.toBeInstanceOf(DelayedError)
    expect(checkpoint).toEqual({})
  })
})

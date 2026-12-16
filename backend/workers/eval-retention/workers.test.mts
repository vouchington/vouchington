import { getDateFromUuidv7, getMinUuidv7ForDate } from '@modules/utils'
import { RETIRE_EVAL_RUNS_JOB, type EvalRetentionData } from '@queues/eval-retention/config'
import { addEvalCase, listEvalRuns, recordEvalRun } from '@services/evals'
import { evalConfig } from '@services/evals/config'
import { startEvalRunRetirement } from '@services/evals/retention'
import { createEvalSet } from '@services/evals/sets'
import { DelayedError } from 'glide-mq'
import { describe, expect, it, onTestFinished } from 'vitest'
import { createClassifierFixtureData } from '../../test-helpers/data-stores/psql/classifier-fixture-data.mts'
import { createEvalPrompt } from '../../test-helpers/data-stores/psql/eval-runner.mts'
import { removeEvalSet } from '../../test-helpers/data-stores/psql/eval-runs.mts'
import { overrideDynamicConfigFieldsForTest } from '../../test-helpers/dynamic-config.mts'
import { createTestUser } from '../../test-helpers/entities/users.mts'
import { processEvalRetentionSweep } from './workers.mts'

async function publishTwoRuns(actorId: string, classifierId: string, promptVersionId: string) {
  const evalSetId = await createEvalSet(actorId, {
    classifierId,
    communityId: null,
    graderKind: 'classifier',
  })
  onTestFinished(async () => {
    await removeEvalSet(evalSetId)
  })
  const caseId = await addEvalCase(actorId, {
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
  const older = await recordEvalRun(actorId, run, [])
  const newest = await recordEvalRun(actorId, run, [])
  return { id: evalSetId, older, newest }
}

describe('eval retention worker', () => {
  it('advances to a later idle set while the earlier set still has a pending run', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(evalConfig, { admin_enabled: true, runs_per_set: 1 }),
    )
    const actor = await createTestUser({ administrator: true })
    const { classifierId } = await createClassifierFixtureData()
    const promptVersionId = await createEvalPrompt(classifierId, 'openai')
    const first = await publishTwoRuns(actor.id, classifierId, promptVersionId)
    const second = await publishTwoRuns(actor.id, classifierId, promptVersionId)
    const time = getDateFromUuidv7(first.id)!
    const before = getMinUuidv7ForDate(new Date(getDateFromUuidv7(second.id)!.getTime() + 1))
    const job = {
      name: RETIRE_EVAL_RUNS_JOB,
      data: { after: getMinUuidv7ForDate(time), before } as EvalRetentionData,
      async updateData(data: EvalRetentionData) {
        job.data = data
      },
      async moveToDelayed(at: number): Promise<never> {
        throw new DelayedError(at)
      },
    }

    await expect(processEvalRetentionSweep(job)).rejects.toBeInstanceOf(DelayedError)
    expect(job.data).toEqual({ after: first.id, before, madeProgress: true })
    expect((await listEvalRuns(actor.id, first.id)).results.map(result => result.id)).toEqual([
      first.newest,
    ])
    expect((await listEvalRuns(actor.id, second.id)).results).toHaveLength(2)

    await expect(processEvalRetentionSweep(job)).rejects.toBeInstanceOf(DelayedError)
    expect(job.data).toEqual({ after: second.id, before, madeProgress: true })
    expect(await startEvalRunRetirement(first.id)).toBe(first.older)
    expect((await listEvalRuns(actor.id, second.id)).results.map(result => result.id)).toEqual([
      second.newest,
    ])

    await expect(processEvalRetentionSweep(job)).rejects.toBeInstanceOf(DelayedError)
    expect(job.data).toEqual({})
  })
})

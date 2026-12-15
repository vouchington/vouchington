import { getDateFromUuidv7, getMinUuidv7ForDate } from '@modules/utils'
import { RETIRE_EVAL_RUNS_JOB, type EvalRetentionData } from '@queues/eval-retention/config'
import { addEvalCase, listEvalRuns, recordEvalRun } from '@services/evals'
import { evalConfig } from '@services/evals/config'
import { createEvalSet } from '@services/evals/sets'
import { DelayedError } from 'glide-mq'
import { describe, expect, it, onTestFinished } from 'vitest'
import { createClassifierFixtureData } from '../../test-helpers/data-stores/psql/classifier-fixture-data.mts'
import { createEvalPrompt } from '../../test-helpers/data-stores/psql/eval-runner.mts'
import { removeEvalSet } from '../../test-helpers/data-stores/psql/eval-runs.mts'
import { overrideDynamicConfigFieldsForTest } from '../../test-helpers/dynamic-config.mts'
import { createTestUser } from '../../test-helpers/entities/users.mts'
import { processEvalRetentionSweep } from './workers.mts'

describe('eval retention worker', () => {
  it('walks an idle set, drains its older run, and resumes walking from the saved key', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(evalConfig, { admin_enabled: true, runs_per_set: 1 }),
    )
    const actor = await createTestUser({ administrator: true })
    const { classifierId } = await createClassifierFixtureData()
    const promptVersionId = await createEvalPrompt(classifierId, 'openai')
    const evalSetId = await createEvalSet(actor.id, {
      classifierId,
      communityId: null,
      graderKind: 'classifier',
    })
    onTestFinished(async () => {
      await removeEvalSet(evalSetId)
    })
    const caseId = await addEvalCase(actor.id, {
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
      planned_cases: [{ id: caseId, priority: 'high' as const, required: true }],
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
    await recordEvalRun(actor.id, run, [])
    const newest = await recordEvalRun(actor.id, run, [])
    const time = getDateFromUuidv7(evalSetId)!
    const before = getMinUuidv7ForDate(new Date(time.getTime() + 1))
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
    expect(job.data).toEqual({ after: evalSetId, before, evalSetId })
    await expect(processEvalRetentionSweep(job)).rejects.toBeInstanceOf(DelayedError)
    expect((await listEvalRuns(actor.id, evalSetId)).results.map(result => result.id)).toEqual([
      newest,
    ])
    await expect(processEvalRetentionSweep(job)).rejects.toBeInstanceOf(DelayedError)
    await expect(processEvalRetentionSweep(job)).rejects.toBeInstanceOf(DelayedError)
    expect(job.data).toEqual({ after: evalSetId, before })
    await expect(processEvalRetentionSweep(job)).resolves.toEqual({ hasMore: false })
  })
})

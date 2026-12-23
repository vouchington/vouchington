import { loadTestEvalActor } from '@voucha/test-helpers/entities/eval-actor'
import { comparison } from '../../test-helpers/entities/eval-comparison.mts'
import { removeEvalSet } from '../../test-helpers/data-stores/psql/eval-runs.mts'
import { afterPostgresTransactionQueryForTest } from '../../test-helpers/injected-postgres-transactions.mts'
import { deleteRetiredEvalRunPage, startEvalRunRetirement } from './retention.mts'
import { loadRunThresholdChart } from './threshold-charts.mts'
import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createClassifierFixture } from '../../test-helpers/data-stores/psql/classifiers.mts'
import { createEvalPrompt } from '../../test-helpers/data-stores/psql/eval-runner.mts'
import { createTestUser } from '../../test-helpers/entities/users.mts'
import { updateEvalCaseExpectedLabels } from './case-labels.mts'
import { addEvalCase } from './cases.mts'
import { createEvalSet } from './sets.mts'
import { evalConfig } from './config.mts'
import { updateEvalSetPrecisionFloor } from './precision-floor.mts'
import { evalRunThresholds, resolveApplicableEvalRunThreshold } from './results.mts'
import { recordEvalRun } from './runs.mts'

describe('eval run results threshold curves', () => {
  it('uses evalStoryChoiceThresholds for story_choice sets including none and wrong winning choices', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true }))
    const admin = await createTestUser({ administrator: true })
    const { storyClassifierId } = await createClassifierFixture()
    const promptVersionId = await createEvalPrompt(storyClassifierId, 'openai', undefined, {
      lower: 0.65,
      upper: 0.95,
    })
    const evalSetId = await createEvalSet(admin, {
      classifierId: storyClassifierId,
      communityId: null,
      graderKind: 'story_choice',
      precisionFloor: 0.5,
    })

    const candidates = [
      {
        key: 'story:s1',
        title: 'S1',
        body: 'Story one',
        candidateKind: 'story' as const,
        storyId: 's1',
      },
      {
        key: 'story:s2',
        title: 'S2',
        body: 'Story two',
        candidateKind: 'story' as const,
        storyId: 's2',
      },
    ]
    const specs = [
      {
        title: 'Case 1',
        expectedLabels: ['story:s1'],
        scores: { 'story:s1': 0.9, 'story:s2': 0.05 },
        passed: true,
      },
      {
        title: 'Case 2',
        expectedLabels: ['none'],
        scores: { 'story:s1': 0.8, 'story:s2': 0.1 },
        passed: false,
      },
      {
        title: 'Case 3',
        expectedLabels: ['story:s2'],
        scores: { 'story:s1': 0.95, 'story:s2': 0.02 },
        passed: false,
      },
    ]

    const caseIds: string[] = []
    for (const spec of specs) {
      caseIds.push(
        await addEvalCase(admin, {
          evalSetId,
          source: { kind: 'custom', title: spec.title, body: spec.title },
          candidates,
          expectedLabels: spec.expectedLabels,
          priority: 'high',
          required: true,
        }),
      )
    }

    const runId = await recordEvalRun(
      admin,
      {
        eval_set_id: evalSetId,
        is_complete_suite: true,
        planned_cases: caseIds.map((id, i) => ({
          id,
          expected_labels: specs[i]!.expectedLabels,
          priority: 'high',
          required: true,
        })),
        attempts_per_arm: 1,
        status: 'completed',
        byo_key_id: null,
        agent_cost_microunits: 0,
        judge_cost_microunits: 0,
        arms: [
          {
            prompt_version_id: promptVersionId,
            provider: 'openai',
            model: 'fixture',
            provider_batch_ids: [],
            is_production_equivalent: true,
          },
        ],
      },
      specs.map((spec, index) => ({
        eval_case_id: caseIds[index]!,
        prompt_version_id: promptVersionId,
        attempt_number: 1,
        passed: spec.passed,
        error_kind: null,
        raw_output: null,
        grader_detail: {},
        candidate_scores: spec.scores,
        cost_microunits: 0,
      })),
    )

    await updateEvalCaseExpectedLabels(admin, evalSetId, caseIds[0]!, ['story:s2'])
    const balanced = await evalRunThresholds(admin, evalSetId, runId, promptVersionId)
    expect(balanced.upper).toEqual([])
    expect(balanced.lower.map(p => p.threshold)).toEqual([0.95, 0.9, 0.8])
    expect(balanced.lower[0]).toMatchObject({
      threshold: 0.95,
      predicted: 1,
      correct: 0,
      relevant: 2,
      precision: 0,
      recall: 0,
    })
    expect(balanced.lower[1]).toMatchObject({
      threshold: 0.9,
      predicted: 2,
      correct: 1,
      relevant: 2,
      precision: 0.5,
      recall: 0.5,
    })
    expect(balanced.suggestion).toEqual({ lower: 0.9, upper: null })
    expect(balanced.reason).toBeNull()

    await updateEvalSetPrecisionFloor(admin, evalSetId, 0.9)
    expect(await evalRunThresholds(admin, evalSetId, runId, promptVersionId)).toMatchObject({
      upper: [],
      suggestion: null,
      reason: 'insufficient_evidence',
    })

    await expect(
      resolveApplicableEvalRunThreshold(admin, evalSetId, runId, promptVersionId, randomUUID()),
    ).rejects.toMatchObject({
      status: 409,
      message: 'Threshold unavailable for this candidate and prompt',
    })
  })
})

describe('eval retirement snapshots', () => {
  it.each(['listEvalRuns', 'evalRunThresholdArm'])(
    'keeps the complete curve after retirement following %s',
    async marker => {
      const { id, evalSetId, promptVersionId, run, attempt } = await comparison()
      onTestFinished(async () => {
        await removeEvalSet(evalSetId)
      })
      run.arms[0]!.is_production_equivalent = true
      const runId = await recordEvalRun(await loadTestEvalActor(id), run, [attempt])
      await recordEvalRun(await loadTestEvalActor(id), run, [attempt])
      onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { runs_per_set: 1 }))
      const read =
        marker === 'listEvalRuns'
          ? async () =>
              evalRunThresholds(await loadTestEvalActor(id), evalSetId, runId, promptVersionId)
          : async () =>
              loadRunThresholdChart(await loadTestEvalActor(id), {
                evalSetId,
                runId,
                promptVersionId,
              })
      const complete = await read()
      expect(complete.upper).toContainEqual(
        expect.objectContaining({ threshold: 0.7199, correct: 1 }),
      )
      const restore = afterPostgresTransactionQueryForTest(
        marker,
        values => values.includes(runId),
        async () => {
          expect(await startEvalRunRetirement(evalSetId)).toBe(runId)
          expect((await deleteRetiredEvalRunPage(runId)).attempts).toBe(1)
          expect((await deleteRetiredEvalRunPage(runId)).verdicts).toBe(1)
          expect((await deleteRetiredEvalRunPage(runId)).arms).toBe(1)
          expect((await deleteRetiredEvalRunPage(runId)).labels).toBe(1)
          expect((await deleteRetiredEvalRunPage(runId)).runs).toBe(1)
        },
      )
      try {
        expect(await read()).toEqual(complete)
      } finally {
        restore()
      }
      await expect(read()).rejects.toMatchObject({ status: 404 })
    },
  )
})

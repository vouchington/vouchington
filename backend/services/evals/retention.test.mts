import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished } from 'vitest'
import { applyEvalRunThreshold } from '../eval-runner/apply-eval-run-threshold.mts'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { comparison } from '../../test-helpers/entities/eval-comparison.mts'
import {
  retainedEvalAttempts,
  removeEvalSet,
} from '../../test-helpers/data-stores/psql/eval-runs.mts'
import { loadEvalJobActor } from './authorization.mts'
import { evalConfig } from './config.mts'
import { listEvalRuns } from './history.mts'
import { assertPromotableEvalPrompt } from './management.mts'
import { evalRunDetail } from './results.mts'
import { deleteRetiredEvalRunPage, startEvalRunRetirement } from './retention.mts'
import { listEvalAttempts, recordEvalRun } from './runs.mts'

describe('eval run retention', () => {
  it('converges after a cap reduction on an idle set and hides a run before draining it', async () => {
    const { id, evalSetId, caseId, promptVersionId, run, attempt } = await comparison()
    const actor = await loadEvalJobActor(id)
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { runs_per_set: 3 }))
    onTestFinished(async () => {
      await removeEvalSet(evalSetId)
    })
    run.planned_cases[0]!.expected_labels.push('no')
    run.arms[0]!.is_production_equivalent = true
    const first = await recordEvalRun(actor, run, [attempt, { ...attempt, attempt_number: 2 }])
    const second = await recordEvalRun(actor, { ...run, status: 'failed' }, [
      attempt,
      {
        ...attempt,
        attempt_number: 2,
        passed: null,
        error_kind: 'provider',
        grader_detail: {
          diagnostic: {
            errors: [
              { code: 'invalid_request', status: 400, message: 'Private example' },
              { code: 'invalid_model' },
            ],
          },
        },
        raw_output: null,
        candidate_scores: {},
      },
    ])
    const detail = await evalRunDetail(actor, evalSetId, second)
    expect(detail.failures).toEqual([
      'provider · HTTP 400 · invalid_request',
      'provider · invalid_model',
    ])
    const newest = await recordEvalRun(actor, run, [attempt])
    const firstInput = { evalSetId, caseId, promptVersionId, runId: first }
    expect((await listEvalAttempts(actor, firstInput)).results).toHaveLength(2)
    await assertPromotableEvalPrompt(actor, evalSetId, first, promptVersionId)
    onTestFinished(
      overrideDynamicConfigFieldsForTest(evalConfig, {
        runs_per_set: 2,
        retirement_child_page_size: 1,
      }),
    )
    expect(await startEvalRunRetirement(evalSetId)).toBe(first)
    expect((await listEvalAttempts(actor, firstInput)).results).toEqual([])
    const drain = () => deleteRetiredEvalRunPage(first)
    expect(await drain()).toEqual({ verdicts: 0, attempts: 1, labels: 0, arms: 0, runs: 0 })
    expect((await listEvalRuns(actor, evalSetId, { before: second })).results).toEqual([])
    await expect(
      assertPromotableEvalPrompt(actor, evalSetId, first, promptVersionId),
    ).rejects.toMatchObject({ status: 409, message: 'Prompt cannot be promoted' })
    await expect(
      applyEvalRunThreshold(actor, evalSetId, first, promptVersionId, randomUUID()),
    ).rejects.toMatchObject({ status: 404, message: 'Eval run unavailable' })
    expect(await drain()).toEqual({ verdicts: 0, attempts: 1, labels: 0, arms: 0, runs: 0 })
    expect(await drain()).toEqual({ verdicts: 1, attempts: 0, labels: 0, arms: 0, runs: 0 })
    expect(await drain()).toEqual({ verdicts: 1, attempts: 0, labels: 0, arms: 0, runs: 0 })
    expect(await drain()).toEqual({ verdicts: 0, attempts: 0, labels: 0, arms: 1, runs: 0 })
    expect(await drain()).toEqual({ verdicts: 0, attempts: 0, labels: 1, arms: 0, runs: 0 })
    expect(await drain()).toEqual({ verdicts: 0, attempts: 0, labels: 1, arms: 0, runs: 0 })
    expect(await drain()).toEqual({ verdicts: 0, attempts: 0, labels: 0, arms: 0, runs: 1 })
    expect(await startEvalRunRetirement(evalSetId)).toBeUndefined()
    expect(await listEvalRuns(actor, evalSetId, { limit: 1 })).toMatchObject({
      results: [
        { id: newest, arms: run.arms, agent_cost_microunits: '42', judge_cost_microunits: '2' },
      ],
      has_next_page: true,
      next_cursor: newest,
    })
    expect(await listEvalRuns(actor, evalSetId, { before: newest })).toMatchObject({
      results: [{ id: second, status: 'failed', verdict: detail.score.verdict }],
      has_next_page: false,
      next_cursor: null,
    })
    const input = { evalSetId, caseId, promptVersionId, runId: second }
    expect((await listEvalAttempts(actor, input)).results).toMatchObject([
      { attempt_number: 2, passed: null, error_kind: 'provider' },
      { ...attempt, cost_microunits: '14' },
    ])
    expect(await retainedEvalAttempts(caseId)).toBe(3)
  })
})

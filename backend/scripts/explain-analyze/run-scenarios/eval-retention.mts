import assert from 'node:assert/strict'
import { write } from '@data-stores/psql'
import { evalConfig, evalLimits } from '@services/evals/config'
import { deleteRetiredEvalRunPage, startEvalRunRetirement } from '@services/evals/retention'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'

export async function captureRetirementPage(evalSetId: string, seededRows: Record<string, number>) {
  const caseCount = evalLimits.max_cases.maxValue
  const attemptsPerCase = evalLimits.max_attempts.maxValue
  const pageSize = evalLimits.retirement_attempt_page_size.maxValue
  const restore = overrideDynamicConfigFieldsForTest(evalConfig, {
    runs_per_set: 1,
    retirement_attempt_page_size: pageSize,
  })
  try {
    const retired = await startEvalRunRetirement(evalSetId)
    assert(retired)
    // One full-size arm suffices: every page resolves one arm before touching attempts.
    await write(
      `/* seedEvalRetirementArm */
       WITH cases AS (
         INSERT INTO eval_cases (eval_set_id, input_snapshot, source_visibility, expected_labels,
           priority, is_required, added_by_id)
         SELECT id, '{"title":"Scale fixture","body":"Input"}', 'custom', ARRAY['technology'],
           'medium', false, created_by_id FROM eval_sets CROSS JOIN generate_series(1, $3::integer)
         WHERE id = $1 RETURNING id
       )
       INSERT INTO eval_attempts (eval_run_arm_id, eval_set_id, eval_case_id, attempt_number,
         candidate_scores, has_passed, cost_microunits)
       SELECT arm.id, $1, cases.id, n, '{"technology":0.98}', true, 20
       FROM eval_run_arms arm CROSS JOIN cases CROSS JOIN generate_series(1, $4::integer) n
       WHERE arm.eval_run_id = $2`,
      [evalSetId, retired, caseCount, attemptsPerCase],
    )
    await write('/* analyzeEvalRetirement */ ANALYZE eval_attempts, eval_run_arms, eval_runs')
    registerScenarioContract('eval-pending-retirement-lookup', {
      seededRows: { eval_runs: seededRows.eval_runs! },
      expectations: [
        { kind: 'usesIndexes', indexes: ['idx_eval_runs__retiring'], noSort: true },
        { kind: 'maxProcessedRows', relation: 'eval_runs', max: 1 },
      ],
    })
    await runAndCapture(
      'eval-pending-retirement-lookup',
      async () => assert.equal(await startEvalRunRetirement(evalSetId), retired),
      undefined,
      'startEvalRunRetirement',
    )
    registerScenarioContract('eval-attempt-retirement-page', {
      seededRows: {
        ...seededRows,
        eval_cases: seededRows.eval_cases! + caseCount,
        eval_attempts: seededRows.eval_attempts! + caseCount * attemptsPerCase,
      },
      expectations: [
        { kind: 'maxProcessedRows', relation: 'eval_attempts', max: 3 * pageSize },
        {
          kind: 'boundedIndexRead',
          relation: 'eval_attempts',
          index: 'uq_eval_attempts__observation',
          keys: ['eval_run_arm_id'],
          ctePagedWrite: {
            cte: 'attempt_page',
            operation: 'Delete',
            targetIndex: 'pk_eval_attempts',
            targetKey: 'id',
            candidateBound: 'eq',
          },
        },
        { kind: 'maxProcessedRows', relation: 'eval_run_arms', max: 1 },
      ],
    })
    await runAndCapture(
      'eval-attempt-retirement-page',
      async () =>
        assert.deepEqual(await deleteRetiredEvalRunPage(retired), {
          attempts: pageSize,
          arms: 0,
          runs: 0,
        }),
      undefined,
      'deleteRetiredEvalAttempts',
    )
  } finally {
    restore()
  }
}

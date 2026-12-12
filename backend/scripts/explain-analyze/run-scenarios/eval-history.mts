import assert from 'node:assert/strict'
import { write } from '@data-stores/psql'
import { listEvalAttempts, listEvalRuns, recordEvalRun } from '@services/evals'
import { evalThresholds } from '@services/evals/thresholds'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture, seedUser } from '../run-support.mts'
import { classifierComparisonPromptVersions } from '../seed-data/classifier-human-vote-comparison.mts'

const promptVersionId = classifierComparisonPromptVersions.community

export async function captureEvalHistory(
  setIds: string[],
  evalSetId: string,
  caseId: string,
  rowsPerSet: number,
) {
  await seedEvalHistory(setIds, rowsPerSet)
  const runId = await recordEvalRun(
    seedUser.id,
    {
      eval_set_id: evalSetId,
      attempts_per_arm: 3,
      status: 'completed',
      byo_key_id: null,
      agent_cost_microunits: 60,
      judge_cost_microunits: 0,
      arms: [
        {
          prompt_version_id: promptVersionId,
          provider: 'openai',
          model: 'gpt-6-luna',
          provider_batch_ids: [],
        },
      ],
    },
    [1, 2, 3].map(attempt_number => ({
      prompt_version_id: promptVersionId,
      eval_case_id: caseId,
      attempt_number,
      raw_output: ['technology'],
      candidate_scores: { technology: 0.98 },
      passed: true,
      grader_detail: { matched: ['technology'] },
      cost_microunits: 20,
      error_kind: null,
    })),
  )
  await write('/* analyzeEvalHistory */ ANALYZE eval_runs, eval_run_arms, eval_attempts')
  const count = setIds.length * rowsPerSet + 1
  const seededRows = {
    eval_runs: count,
    eval_run_arms: count,
    eval_attempts: count * 3,
    eval_cases: count,
  }
  registerScenarioContract('eval-run-page', {
    seededRows,
    expectations: [
      { kind: 'usesIndexes', indexes: ['idx_eval_runs__history'], noSort: true, maxRows: 11 },
      { kind: 'maxProcessedRows', relation: 'eval_run_arms', max: 11 },
    ],
  })
  await runAndCapture(
    'eval-run-page',
    async () => {
      const page = await listEvalRuns(seedUser.id, evalSetId, { before: runId, limit: 10 })
      assert.equal(page.has_next_page, true)
      assert.equal(page.results.length, 10)
    },
    undefined,
    'listEvalRuns',
  )
  registerScenarioContract('eval-attempt-page', {
    seededRows,
    expectations: [{ kind: 'maxProcessedRows', relation: 'eval_attempts', max: 3 }],
  })
  await runAndCapture(
    'eval-attempt-page',
    async () => {
      const page = await listEvalAttempts(seedUser.id, {
        evalSetId,
        runId,
        promptVersionId,
        caseId,
        limit: 2,
      })
      // A page of exclusively positive examples cannot calibrate a negative bound.
      const chart = evalThresholds(
        promptVersionId,
        [{ id: caseId, expected_labels: ['technology'] }],
        page.results,
        1,
      )
      assert.equal(chart.upper[0]?.correct, 2)
      assert.equal(chart.reason, 'insufficient_evidence')
      assert.equal(page.has_next_page, true)
      assert.deepEqual(
        page.results.map(row => row.attempt_number),
        [3, 2],
      )
    },
    undefined,
    'listEvalAttempts',
  )
}

// One pilot case per historical run. Each suite has its own arm and three observations per run.
async function seedEvalHistory(setIds: string[], rowsPerSet: number) {
  await write(
    `/* seedEvalHistory */
     WITH runs AS (
       INSERT INTO eval_runs (eval_set_id, classifier_id, community_id, requested_by_id,
         status, attempts_per_arm, agent_cost_microunits, judge_cost_microunits)
       SELECT s.id, s.classifier_id, s.community_id, s.created_by_id, 'completed', 3, 60, 0
       FROM eval_sets s CROSS JOIN generate_series(1, $2::integer) n
       WHERE s.id = ANY($1::uuid[]) ORDER BY n, s.id
       RETURNING id, eval_set_id, classifier_id
     ), arms AS (
       INSERT INTO eval_run_arms (eval_run_id, eval_set_id, classifier_id, prompt_version_id,
         provider, model, provider_batch_ids)
       SELECT id, eval_set_id, classifier_id, $3, 'openai', 'gpt-6-luna', '{}' FROM runs
       RETURNING id, eval_set_id
     )
     INSERT INTO eval_attempts (eval_run_arm_id, eval_set_id, eval_case_id, attempt_number,
       raw_output, candidate_scores, has_passed, grader_detail, cost_microunits)
     SELECT a.id, a.eval_set_id, c.id, n, '["technology"]', '{"technology":0.98}', true, '{}', 20
     FROM arms a CROSS JOIN generate_series(1, 3) n
     CROSS JOIN LATERAL (
       SELECT id FROM eval_cases WHERE eval_set_id = a.eval_set_id ORDER BY id LIMIT 1
     ) c`,
    [setIds, rowsPerSet, promptVersionId],
  )
}

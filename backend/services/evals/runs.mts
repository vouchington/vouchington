import { consumeEvalJob } from './quota.mts'
import { beginTransaction, write } from '@data-stores/psql'
import assert from 'http-assert'
import { authorizeEvalSet } from './authorization.mts'
import { evalLimits, getEvalConfig } from './config.mts'
import { evalPage, evalPageSize } from './pagination.mts'

import { assertRunPlan, type Run, type Attempt, type HistoryRow } from './run-types.mts'

// Publish one immutable terminal record, including partial results after early stopping.
// The runner owns work in progress. No provider calls happen inside this transaction.
export async function recordEvalRun(
  currentUserId: string,
  run: Run,
  attempts: Attempt[],
  claim?: { id: string; revision: number },
) {
  // A fenced worker can close a refused job after role loss. The transaction must
  // consume the matching requester/set/revision before writing any history.
  const set =
    claim && run.status === 'cancelled'
      ? (
          await write<{ classifier_id: string; community_id: string | null }>(
            '/* cancelledEvalScope */ SELECT classifier_id, community_id FROM eval_sets WHERE id = $1',
            [run.eval_set_id],
          )
        ).rows[0]
      : await authorizeEvalSet(currentUserId, run.eval_set_id)
  assert(set, 404, 'Eval set unavailable')
  assertRunPlan(run, attempts)
  const { runsPerSet } = getEvalConfig()
  await using query = await beginTransaction()
  // lock-reason: prevents: restoring requester identity after deletion; writer: deleteUser.
  await query(`/* recordEvalRun.lockActiveUser */ SELECT fn_lock_active_user_for_mutation($1)`, [
    currentUserId,
  ])
  if (claim) {
    await consumeEvalJob({ query, claim, currentUserId, run, attempts })
  }
  const communityPilot = set.community_id !== null && run.attempts_per_arm === 1
  const { rows } = await query<{ id: string }>(
    `/* recordEvalRun */
       INSERT INTO eval_runs (job_id, eval_set_id, classifier_id, community_id, requested_by_id,
         byo_key_id, status, attempts_per_arm, agent_cost_microunits, judge_cost_microunits,
         judge_prompt_version_id, judge_provider, judge_model, planned_cases, is_complete_suite)
       VALUES ($12, $1, $2, $3, $4, $5, $6, $7, $8, $9, $13, $14, $15, $10, $11)
       RETURNING id`,
    [
      run.eval_set_id,
      set.classifier_id,
      set.community_id,
      currentUserId,
      run.byo_key_id,
      run.status,
      run.attempts_per_arm,
      run.agent_cost_microunits,
      run.judge_cost_microunits,
      JSON.stringify(
        run.planned_cases.map(({ id, priority, required }) => ({ id, priority, required })),
      ),
      run.is_complete_suite,
      run.byo_key_id || communityPilot ? (claim?.id ?? null) : null,
      run.judge_prompt_version_id ?? null,
      run.judge_provider ?? null,
      run.judge_model ?? null,
    ],
  )
  const saved = rows[0]!
  const { rowCount } = await query(
    `/* recordEvalObservations */
       WITH arms AS (
         INSERT INTO eval_run_arms (eval_run_id, eval_set_id, classifier_id, prompt_version_id,
           provider, model, provider_batch_ids, is_production_equivalent, effective_bounds)
         SELECT $1, $2, $3, prompt_version_id, provider, model, provider_batch_ids, is_production_equivalent, effective_bounds
         FROM jsonb_to_recordset($4) AS input(prompt_version_id uuid, provider eval_model_providers,
           model text, provider_batch_ids text[], is_production_equivalent boolean, effective_bounds jsonb)
         RETURNING id, prompt_version_id
       )
       INSERT INTO eval_attempts (eval_run_arm_id, eval_set_id, eval_case_id, attempt_number,
         raw_output, candidate_scores, has_passed, grader_detail, cost_microunits, error_kind)
       SELECT arms.id, $2, a.eval_case_id, a.attempt_number, a.raw_output, a.candidate_scores,
         a.passed, a.grader_detail, a.cost_microunits, a.error_kind
       FROM jsonb_to_recordset($5) AS a(prompt_version_id uuid, eval_case_id uuid,
         attempt_number integer, raw_output jsonb, candidate_scores jsonb, passed boolean,
         grader_detail jsonb, cost_microunits bigint, error_kind eval_error_kinds)
       JOIN arms USING (prompt_version_id)
       JOIN eval_cases c ON c.eval_set_id = $2 AND c.id = a.eval_case_id
       WHERE $6::boolean OR c.source_visibility IN ('public', 'custom')`,
    [
      saved.id,
      run.eval_set_id,
      set.classifier_id,
      JSON.stringify(run.arms),
      JSON.stringify(attempts),
      run.byo_key_id === null,
    ],
  )
  assert(rowCount === attempts.length, 400, 'Ineligible eval case or arm')
  // Concurrent publications can temporarily exceed the cap. The next insert prunes the excess.
  await query(
    `/* retireEvalRuns */
       DELETE FROM eval_runs WHERE id IN (
         SELECT id FROM eval_runs WHERE eval_set_id = $1 AND id < (
           SELECT min(recent.id::text)::uuid FROM (
             SELECT id FROM eval_runs WHERE eval_set_id = $1 ORDER BY id DESC LIMIT $2
           ) recent
         ) ORDER BY id LIMIT $3
       )`,
    [run.eval_set_id, runsPerSet, evalLimits.runs_per_set.maxValue],
  )
  await query.commit()
  return saved.id
}

export async function listEvalRuns(
  currentUserId: string,
  evalSetId: string,
  options: { before?: string; limit?: number } = {},
) {
  await authorizeEvalSet(currentUserId, evalSetId)
  const limit = evalPageSize(options.limit)
  const { rows } = await write<HistoryRow>(
    `/* listEvalRuns */
     SELECT r.id, r.created_at, r.eval_set_id, r.community_id, r.requested_by_id,
       r.status, r.attempts_per_arm, r.planned_cases, r.is_complete_suite, r.byo_key_id, r.agent_cost_microunits::text,
       r.judge_cost_microunits::text, r.judge_prompt_version_id, r.judge_provider, r.judge_model, (
         SELECT jsonb_agg(jsonb_build_object('prompt_version_id', a.prompt_version_id,
           'is_production_equivalent', a.is_production_equivalent,
           'provider', a.provider, 'model', a.model, 'provider_batch_ids', a.provider_batch_ids,
           'effective_bounds', a.effective_bounds)
           ORDER BY a.id)
         FROM eval_run_arms a WHERE a.eval_run_id = r.id
       ) AS arms
     FROM eval_runs r WHERE r.eval_set_id = $1 AND r.id < $2
     ORDER BY r.id DESC LIMIT $3`,
    [evalSetId, options.before ?? 'ffffffff-ffff-ffff-ffff-ffffffffffff', limit + 1],
  )
  return evalPage(
    rows.map(row => ({
      ...row,
      is_production_equivalent: row.arms.every(arm => arm.is_production_equivalent),
    })),
    limit,
  )
}

// Read one case at a time. Raw responses and explanations may quote the source, so
// the results projection suppresses both after deletion, including for exports.
export async function listEvalAttempts(
  currentUserId: string,
  input: {
    evalSetId: string
    runId: string
    promptVersionId: string
    caseId: string
    before?: number
    limit?: number
  },
) {
  await authorizeEvalSet(currentUserId, input.evalSetId)
  const limit = evalPageSize(input.limit)
  const { rows } = await write<
    Omit<Attempt, 'cost_microunits'> & {
      cost_microunits: string
      is_production_equivalent: boolean
    }
  >(
    `/* listEvalAttempts */
     SELECT arm.prompt_version_id, a.eval_case_id, a.attempt_number, a.candidate_scores,
       arm.is_production_equivalent,
       a.has_passed AS passed, a.cost_microunits::text, a.error_kind,
       CASE WHEN COALESCE(c.source_deleted_at, p.deleted_at, i.deleted_at) IS NULL
         THEN a.raw_output ELSE to_jsonb('[source deleted]'::text) END AS raw_output,
       CASE WHEN COALESCE(c.source_deleted_at, p.deleted_at, i.deleted_at) IS NULL
         THEN a.grader_detail ELSE to_jsonb('[source deleted]'::text) END AS grader_detail
     FROM eval_run_arms arm
     JOIN eval_attempts a ON a.eval_run_arm_id = arm.id
     JOIN eval_cases c ON c.eval_set_id = a.eval_set_id AND c.id = a.eval_case_id
     LEFT JOIN posts p ON p.id = c.source_post_id
     LEFT JOIN rss_feed_items i ON i.id = c.source_rss_feed_item_id
     WHERE arm.eval_set_id = $1 AND arm.eval_run_id = $2 AND arm.prompt_version_id = $3
       AND a.eval_case_id = $4 AND a.attempt_number < $5::bigint
     ORDER BY a.attempt_number DESC LIMIT $6`,
    [
      input.evalSetId,
      input.runId,
      input.promptVersionId,
      input.caseId,
      input.before ?? 2147483648,
      limit + 1,
    ],
  )
  const results = rows.slice(0, limit)
  const has_next_page = rows.length > limit
  return {
    results,
    has_next_page,
    next_cursor: has_next_page ? results[limit - 1]!.attempt_number : null,
  }
}

import { consumeEvalJob } from './quota.mts'
import { beginTransaction, write } from '@data-stores/psql'
import assert from 'http-assert'
import { authorizeEvalSet, type EvalActor } from './authorization.mts'
import { evalPageSize } from './pagination.mts'

import { assertRunPlan, type Run, type Attempt } from './run-types.mts'

// Publish one immutable terminal record, including partial results after early stopping.
// The runner owns work in progress. No provider calls happen inside this transaction.
export async function recordEvalRun(
  actor: EvalActor,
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
      : await authorizeEvalSet(actor, run.eval_set_id)
  assert(set, 404, 'Eval set unavailable')
  assertRunPlan(run, attempts)
  await using query = await beginTransaction()
  // lock-reason: prevents: restoring requester identity after deletion; writer: deleteOwnAccount and deleteUserAsStaff.
  await query(`/* recordEvalRun.lockActiveUser */ SELECT fn_lock_active_user_for_mutation($1)`, [
    actor.id,
  ])
  if (claim) {
    await consumeEvalJob({ query, claim, currentUserId: actor.id, run, attempts })
  }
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
      actor.id,
      run.byo_key_id,
      run.status,
      run.attempts_per_arm,
      run.agent_cost_microunits,
      run.judge_cost_microunits,
      JSON.stringify(
        run.planned_cases.map(({ id, priority, required }) => ({ id, priority, required })),
      ),
      run.is_complete_suite,
      claim?.id ?? null,
      run.judge_prompt_version_id ?? null,
      run.judge_provider ?? null,
      run.judge_model ?? null,
    ],
  )
  const saved = rows[0]!
  const { rowCount } = await query(
    `/* recordEvalObservations */
       WITH plan AS (
         SELECT id, expected_labels, case_position
         FROM jsonb_to_recordset($6) AS input(id uuid, expected_labels text[], case_position integer)
       ), frozen AS (
         INSERT INTO eval_run_case_labels (eval_run_id, eval_set_id, classifier_id, eval_case_id, position, expected_label)
         SELECT $1, $2, $3, c.id, answer.position, answer.label
         FROM plan
         JOIN eval_cases c ON c.eval_set_id = $2 AND c.id = plan.id
         CROSS JOIN LATERAL unnest(plan.expected_labels) WITH ORDINALITY AS answer(label, position)
       ), arms AS (
         INSERT INTO eval_run_arms (eval_run_id, eval_set_id, classifier_id, prompt_version_id,
           provider, model, provider_batch_ids, is_production_equivalent, effective_bounds)
         SELECT $1, $2, $3, prompt_version_id, provider, model, provider_batch_ids, is_production_equivalent, effective_bounds
         FROM jsonb_to_recordset($4) AS input(prompt_version_id uuid, provider eval_model_providers,
           model text, provider_batch_ids text[], is_production_equivalent boolean, effective_bounds jsonb)
         RETURNING id, prompt_version_id
       ), grades AS (
         INSERT INTO eval_run_arm_verdicts (eval_run_arm_id, case_position, attempt_number, has_passed)
         SELECT arms.id, plan.case_position, grade.attempt_number, grade.passed
         FROM jsonb_to_recordset($5) AS grade(prompt_version_id uuid, eval_case_id uuid, attempt_number integer, passed boolean)
         JOIN arms USING (prompt_version_id)
         JOIN plan ON plan.id = grade.eval_case_id
       )
       INSERT INTO eval_attempts (eval_run_arm_id, eval_set_id, eval_case_id, attempt_number, expected_label_count,
         raw_output, candidate_scores, has_passed, grader_detail, cost_microunits, error_kind)
       SELECT arms.id, $2, a.eval_case_id, a.attempt_number, cardinality(plan.expected_labels), a.raw_output, a.candidate_scores,
         a.passed, a.grader_detail, a.cost_microunits, a.error_kind
       FROM jsonb_to_recordset($5) AS a(prompt_version_id uuid, eval_case_id uuid,
         attempt_number integer, raw_output jsonb, candidate_scores jsonb, passed boolean,
         grader_detail jsonb, cost_microunits bigint, error_kind eval_error_kinds)
       JOIN arms USING (prompt_version_id)
       JOIN plan ON plan.id = a.eval_case_id
       JOIN eval_cases c ON c.eval_set_id = $2 AND c.id = a.eval_case_id
       WHERE $7::boolean OR c.source_visibility IN ('public', 'custom')`,
    [
      saved.id,
      run.eval_set_id,
      set.classifier_id,
      JSON.stringify(run.arms),
      JSON.stringify(attempts),
      JSON.stringify(run.planned_cases.map((row, i) => ({ ...row, case_position: i + 1 }))),
      run.byo_key_id === null,
    ],
  )
  assert(rowCount === attempts.length, 400, 'Ineligible eval case or arm')
  await query.commit()
  return saved.id
}

// Read one case at a time. Raw responses and explanations may quote the source, so
// the results projection suppresses both after deletion, including for exports.
export async function listEvalAttempts(
  actor: EvalActor,
  input: {
    evalSetId: string
    runId: string
    promptVersionId: string
    caseId: string
    before?: number
    limit?: number
  },
) {
  await authorizeEvalSet(actor, input.evalSetId)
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
       CASE WHEN COALESCE(c.source_deleted_at, LEAST(p.deleted_at, i.deleted_at, story.deleted_at)) IS NULL
         THEN a.raw_output ELSE to_jsonb('[source deleted]'::text) END AS raw_output,
       CASE WHEN COALESCE(c.source_deleted_at, LEAST(p.deleted_at, i.deleted_at, story.deleted_at)) IS NULL
         THEN a.grader_detail ELSE to_jsonb('[source deleted]'::text) END AS grader_detail
     FROM eval_runs r
     JOIN eval_run_arms arm ON arm.eval_run_id = r.id AND arm.eval_set_id = r.eval_set_id
     JOIN eval_attempts a ON a.eval_run_arm_id = arm.id
     JOIN eval_cases c ON c.eval_set_id = a.eval_set_id AND c.id = a.eval_case_id
     LEFT JOIN posts p ON p.id = c.source_post_id
     LEFT JOIN rss_feed_items i ON i.id = c.source_rss_feed_item_id
     LEFT JOIN stories story ON story.id=c.source_story_id
     WHERE r.eval_set_id = $1 AND r.id = $2 AND r.retirement_started_at IS NULL
       AND arm.prompt_version_id = $3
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

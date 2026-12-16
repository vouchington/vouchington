import { write } from '@data-stores/psql'

// One pilot case per historical run. Each suite has its own arm and three observations per run.
export async function seedEvalHistory(
  setIds: string[],
  rowsPerSet: number,
  promptVersionId: string,
) {
  await write(
    `/* seedEvalHistory */
     WITH runs AS (
       INSERT INTO eval_runs (eval_set_id, classifier_id, community_id, requested_by_id,
         status, attempts_per_arm, is_complete_suite, agent_cost_microunits, judge_cost_microunits, planned_cases)
       SELECT s.id, s.classifier_id, s.community_id, s.created_by_id, 'completed', 3, false, 60, 0,
         jsonb_build_array(jsonb_build_object('id', c.id, 'priority', c.priority, 'required', c.is_required))
       FROM eval_sets s CROSS JOIN generate_series(1, $2::integer) n
       CROSS JOIN LATERAL (
         SELECT id, priority, is_required FROM eval_cases WHERE eval_set_id = s.id ORDER BY id LIMIT 1
       ) c
       WHERE s.id = ANY($1::uuid[]) ORDER BY n, s.id
       RETURNING id, eval_set_id, classifier_id
     ), frozen AS (
       INSERT INTO eval_run_case_labels (eval_run_id, eval_set_id, classifier_id, eval_case_id, position, expected_label)
       SELECT r.id, r.eval_set_id, r.classifier_id, c.id, answer.position, answer.label FROM runs r
       CROSS JOIN LATERAL (
         SELECT id, expected_labels FROM eval_cases WHERE eval_set_id = r.eval_set_id ORDER BY id LIMIT 1
       ) c
       CROSS JOIN LATERAL unnest(c.expected_labels) WITH ORDINALITY AS answer(label, position)
     ), arms AS (
       INSERT INTO eval_run_arms (eval_run_id, eval_set_id, classifier_id, prompt_version_id,
         provider, model, provider_batch_ids, is_production_equivalent)
       SELECT id, eval_set_id, classifier_id, $3, 'openai', 'gpt-6-luna', '{}',true FROM runs
       RETURNING id, eval_set_id
     )
     INSERT INTO eval_attempts (eval_run_arm_id, eval_set_id, eval_case_id, attempt_number, expected_label_count,
       raw_output, candidate_scores, has_passed, grader_detail, cost_microunits)
     SELECT a.id, a.eval_set_id, c.id, n, cardinality(c.expected_labels), '["technology"]', '{"technology":0.98}', true, '{}', 20
     FROM arms a CROSS JOIN generate_series(1, 3) n
     CROSS JOIN LATERAL (
       SELECT id, expected_labels FROM eval_cases WHERE eval_set_id = a.eval_set_id ORDER BY id LIMIT 1
     ) c`,
    [setIds, rowsPerSet, promptVersionId],
  )
}

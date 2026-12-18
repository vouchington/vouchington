import { scoreCase, runVerdict } from './scoring.mts'
import { beginTransaction, write, type QueryExecutor } from '@data-stores/psql'
import { authorizeEvalSet, type EvalActor } from './authorization.mts'
import { evalPage, evalPageSize } from './pagination.mts'
import type { HistoryRow } from './run-types.mts'
export async function listEvalRuns(
  actor: EvalActor,
  evalSetId: string,
  options: { before?: string; limit?: number } = {},
) {
  await using query = await beginTransaction({ isolationLevel: 'repeatable read' })
  const { page } = await readEvalHistory(actor, evalSetId, { ...options, query })
  // Only the first arm decides the verdict. Retained grades survive source expiry.
  const { rows } = await query<{ id: string; case_position: number; passed: boolean | null }>(
    `/* evalHistoryGrades */
     SELECT a.eval_run_id AS id, v.case_position, v.has_passed AS passed
     FROM (SELECT DISTINCT ON (eval_run_id) id,eval_run_id FROM eval_run_arms
       WHERE eval_run_id=ANY($1::uuid[]) ORDER BY eval_run_id,id LIMIT $3) a
     JOIN eval_run_arm_verdicts v ON v.eval_run_arm_id=a.id
     ORDER BY a.eval_run_id,v.case_position,v.attempt_number LIMIT $2`,
    [
      page.results.map(run => run.id),
      page.results.reduce((n, run) => n + run.planned_cases.length * run.attempts_per_arm, 0),
      page.results.length,
    ],
  )
  await query.commit()
  const grades = Map.groupBy(rows, row => row.id)
  return {
    ...page,
    results: page.results.map(run => {
      const cases = Map.groupBy(grades.get(run.id) ?? [], row => row.case_position)
      const verdict = runVerdict(
        run.planned_cases.map((item, i) =>
          scoreCase(item, cases.get(i + 1) ?? [], run.attempts_per_arm, 'fixed'),
        ),
      )
      return { ...run, verdict }
    }),
  }
}

export async function readEvalHistory(
  actor: EvalActor,
  evalSetId: string,
  options: { before?: string; limit?: number; runId?: string; query?: QueryExecutor } = {},
) {
  const { query = write } = options
  const scope = await authorizeEvalSet(actor, evalSetId, { query })
  const limit = evalPageSize(options.limit)
  const { rows } = await query<HistoryRow>(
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
     FROM eval_runs r WHERE r.eval_set_id = $1 AND r.id < $2 AND r.retirement_started_at IS NULL AND ($4::uuid IS NULL OR r.id = $4 OR r.job_id = $4)
     ORDER BY r.id DESC LIMIT $3`,
    [
      evalSetId,
      options.before ?? 'ffffffff-ffff-ffff-ffff-ffffffffffff',
      limit + 1,
      options.runId ?? null,
    ],
  )
  return {
    scope,
    page: evalPage(
      rows.map(row => ({
        ...row,
        is_production_equivalent: row.arms.every(arm => arm.is_production_equivalent),
      })),
      limit,
    ),
  }
}

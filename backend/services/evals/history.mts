import { write, type QueryExecutor } from '@data-stores/psql'
import { authorizeEvalSet } from './authorization.mts'
import { evalPage, evalPageSize } from './pagination.mts'
import type { HistoryRow } from './run-types.mts'
export async function listEvalRuns(
  currentUserId: string,
  evalSetId: string,
  options: { before?: string; limit?: number } = {},
) {
  return (await readEvalHistory(currentUserId, evalSetId, options)).page
}

export async function readEvalHistory(
  currentUserId: string,
  evalSetId: string,
  options: { before?: string; limit?: number; runId?: string; query?: QueryExecutor } = {},
) {
  const { query = write } = options
  const scope = await authorizeEvalSet(currentUserId, evalSetId, { query })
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

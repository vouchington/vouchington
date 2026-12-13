import createHttpError from 'http-errors'
import { EVAL_QUOTA_EXHAUSTED } from '@modules/on-error/error-codes'
import type { QueryExecutor } from '@data-stores/psql'
import assert from 'http-assert'
import { getEvalConfig } from './config.mts'
import type { Run, Attempt } from './run-types.mts'

export async function reserveQuota(
  query: QueryExecutor,
  communityId: string,
  caseId: string | null,
  jobId: string,
) {
  const config = getEvalConfig()
  const limit = caseId === null ? config.fullRunsPerCommunity : config.pilotsPerCase
  // A competing insert can take the same free position. Retry with a fresh
  // snapshot, bounded by the number of places that can be claimed.
  for (let attempt = 0; attempt < limit; attempt++) {
    /* oxlint-disable no-await-in-loop -- Only a conflict needs another snapshot. */
    // no-mistakes-disable-next-line query-reached-per-item: a unique conflict requires a fresh statement snapshot, bounded by the hard quota maximum
    const { rows } = await query<{ reserved: boolean; available: boolean }>(
      `/* reserveEvalQuota */
       WITH used AS (
         SELECT position FROM eval_quota_charges
         WHERE community_id = $1 AND (eval_case_id = $2 OR ($2::uuid IS NULL AND eval_case_id IS NULL))
         LIMIT $4::integer
       ), free AS (
         SELECT n FROM generate_series(1, $4::integer) n
         WHERE NOT EXISTS (SELECT FROM used WHERE position = n) AND (SELECT count(*) FROM used) < $4
         ORDER BY n LIMIT 1
       ), reserved AS (
         INSERT INTO eval_quota_charges (community_id, eval_case_id, eval_job_id, position)
         SELECT $1, $2, $3, n FROM free ORDER BY n ASC NULLS LAST
         ON CONFLICT ON CONSTRAINT uq_eval_quota_charges__position DO NOTHING RETURNING id
       )
       SELECT EXISTS(SELECT FROM reserved) AS reserved, EXISTS(SELECT FROM free) AS available`,
      [communityId, caseId, jobId, limit],
    )
    /* oxlint-enable no-await-in-loop */
    if (rows[0]!.reserved) return
    if (!rows[0]!.available) break
  }
  throw createHttpError(
    429,
    'Community eval quota exhausted. Bring your own API key to run more evals.',
    {
      code: EVAL_QUOTA_EXHAUSTED,
      details: { scope: caseId === null ? 'community' : 'case', limit, bring_your_own_key: true },
    },
  )
}

export async function consumeEvalJob({
  query,
  claim,
  currentUserId,
  run,
  attempts,
}: {
  query: QueryExecutor
  claim: { id: string; revision: number }
  currentUserId: string
  run: Run
  attempts: Attempt[]
}) {
  // Expiration and platform failures release the reservation by cascade.
  // A stale worker rolls this change back when the revision check fails.
  if (
    run.status !== 'cancelled' &&
    !attempts.some(a => a.error_kind !== null && a.error_kind !== 'invalid_output')
  ) {
    await query(
      `/* spendEvalQuota */ UPDATE eval_quota_charges SET eval_job_id = NULL WHERE eval_job_id = $1`,
      [claim.id],
    )
  }
  const consumed = await query(
    `/* publishEvalJob */
       DELETE FROM eval_jobs WHERE id = $1 AND revision = $2
         AND requested_by_id = $3 AND eval_set_id = $4`,
    [claim.id, claim.revision, currentUserId, run.eval_set_id],
  )
  assert(consumed.rowCount, 409, 'Eval job claim expired')
}

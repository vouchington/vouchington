import type { TransactionQuery } from '@data-stores/psql'
import { getEvalConfig } from './config.mts'

// Privacy changes apply even during rollout pauses. Each batch removes its own matches.
// Finish before the caller commits so a partial scrub never becomes visible.
async function scrubMatches(query: TransactionQuery, id: string, ...statements: string[]) {
  const { maxPageSize } = getEvalConfig()
  for (const statement of statements) {
    let count
    do {
      // oxlint-disable-next-line no-await-in-loop -- the next batch depends on the previous update
      count = (await query(statement, [id, maxPageSize])).rowCount // no-mistakes-disable-line query-reached-per-item: each fixed deletion phase drains maxPageSize matches at a time until a short page, in transaction order.
    } while (count === maxPageSize)
  }
}

export async function hideDeletedEvalSource(query: TransactionQuery, postId: string) {
  await scrubMatches(
    query,
    postId,
    `/* hideDeletedEvalSource */
     UPDATE eval_cases SET source_deleted_at = CURRENT_TIMESTAMP
     WHERE id IN (SELECT id FROM eval_cases
       WHERE source_post_id = $1 AND source_deleted_at IS NULL LIMIT $2)`,
  )
}

export async function anonymizeEvalActor(query: TransactionQuery, userId: string) {
  // The owner and provider constraint limits each account to three rows.
  await query('/* deletePersonalEvalKeys */ DELETE FROM eval_provider_keys WHERE user_id = $1', [
    userId,
  ])
  await scrubMatches(
    query,
    userId,
    `/* cancelDeletedActorEvalJobs */
       DELETE FROM eval_jobs WHERE id IN (
         SELECT id FROM eval_jobs WHERE requested_by_id = $1 LIMIT $2
       )`,
    `/* anonymizeEvalCreator */
     UPDATE eval_sets SET created_by_id = NULL
     WHERE id IN (SELECT id FROM eval_sets WHERE created_by_id = $1 LIMIT $2)`,
    `/* anonymizeEvalCurator */
     UPDATE eval_cases SET added_by_id = NULL
     WHERE id IN (SELECT id FROM eval_cases WHERE added_by_id = $1 LIMIT $2)`,
    `/* anonymizeEvalRequester */
     UPDATE eval_runs SET requested_by_id = NULL
     WHERE id IN (SELECT id FROM eval_runs WHERE requested_by_id = $1 LIMIT $2)`,
  )
}

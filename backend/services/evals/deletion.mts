import { write, type TransactionQuery } from '@data-stores/psql'
import { getEvalConfig } from './config.mts'

type ScrubPage = (limit: number) => Promise<{ rowCount: number | null }>

// Privacy changes apply even during rollout pauses. Each batch removes its own matches.
// Finish before the caller commits so a partial scrub never becomes visible.
async function scrubMatches(...pages: ScrubPage[]) {
  const { maxPageSize } = getEvalConfig()
  for (const scrubPage of pages) {
    let count
    do {
      // oxlint-disable-next-line no-await-in-loop -- the next batch depends on the previous update
      count = (await scrubPage(maxPageSize)).rowCount
    } while (count === maxPageSize)
  }
}

// Deleted rows leave the partial index. The next daily run resumes at the oldest remaining case.
export async function expireEvalCases() {
  const { expiryBatchSize } = getEvalConfig()
  const { rowCount } = await write(
    `/* expireEvalCases */
     DELETE FROM eval_cases WHERE id IN (
       SELECT id FROM eval_cases
       WHERE source_deleted_at <= CURRENT_TIMESTAMP - INTERVAL '90 days'
       ORDER BY source_deleted_at, id LIMIT $1
     ) AND source_deleted_at <= CURRENT_TIMESTAMP - INTERVAL '90 days'`,
    [expiryBatchSize],
  )
  return rowCount
}

export async function anonymizeEvalActor(query: TransactionQuery, userId: string) {
  // The owner and provider constraint limits each account to three rows.
  await query('/* deletePersonalEvalKeys */ DELETE FROM eval_provider_keys WHERE user_id = $1', [
    userId,
  ])
  await scrubMatches(
    limit =>
      query(
        `/* cancelDeletedActorEvalJobs */
       DELETE FROM eval_jobs WHERE id IN (
         SELECT id FROM eval_jobs WHERE requested_by_id = $1 LIMIT $2
       )`,
        [userId, limit],
      ),
    limit =>
      query(
        `/* anonymizeEvalCreator */
     UPDATE eval_sets SET created_by_id = NULL
     WHERE id IN (SELECT id FROM eval_sets WHERE created_by_id = $1 LIMIT $2)`,
        [userId, limit],
      ),
    limit =>
      query(
        `/* anonymizeEvalCurator */
     UPDATE eval_cases SET added_by_id = NULL
     WHERE id IN (SELECT id FROM eval_cases WHERE added_by_id = $1 LIMIT $2)`,
        [userId, limit],
      ),
    limit =>
      query(
        `/* anonymizeEvalRequester */
     UPDATE eval_runs SET requested_by_id = NULL
     WHERE id IN (SELECT id FROM eval_runs WHERE requested_by_id = $1 LIMIT $2)`,
        [userId, limit],
      ),
  )
}

import { write, type QueryExecutor, type TransactionQuery } from '@data-stores/psql'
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

// Soft deletion leaves cases untouched. Readers already redact from the source join.
// Page before checking sources so even a page of entirely live inputs costs one bounded read.
// Descending UUIDs keep new captures behind the cursor until the next pass.
// A short page has no ID at the limit, resetting the boundary. Compare the old
// position so overlapping deliveries cannot overwrite a newer checkpoint.
export async function repairEvalCaseSources(query: QueryExecutor = write) {
  const { expiryBatchSize } = getEvalConfig()
  const { rows } = await query<{ cursor_case_id: string | null }>(
    `/* repairEvalCaseSources */
     WITH position AS (
       SELECT cursor_case_id FROM eval_case_repair_cursors WHERE is_singleton
     ), page AS (
       SELECT id, source_post_id, source_rss_feed_item_id FROM eval_cases
       WHERE source_deleted_at IS NULL AND source_visibility <> 'custom'
         AND id < COALESCE((SELECT cursor_case_id FROM position), 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)
       ORDER BY id DESC LIMIT $1
     ), repaired AS (
       UPDATE eval_cases c SET source_deleted_at = COALESCE(p.deleted_at, i.deleted_at, CURRENT_TIMESTAMP)
       FROM page
       LEFT JOIN posts p ON p.id = page.source_post_id
       LEFT JOIN rss_feed_items i ON i.id = page.source_rss_feed_item_id
       WHERE c.id = page.id AND c.source_deleted_at IS NULL
         AND (p.id IS NULL OR p.deleted_at IS NOT NULL)
         AND (i.id IS NULL OR i.deleted_at IS NOT NULL)
     )
     UPDATE eval_case_repair_cursors
     SET cursor_case_id = (SELECT (array_agg(id ORDER BY id DESC))[$1] FROM page)
     WHERE is_singleton AND cursor_case_id IS NOT DISTINCT FROM (SELECT cursor_case_id FROM position)
     RETURNING cursor_case_id`,
    [expiryBatchSize],
  )
  return rows[0]?.cursor_case_id
}

// A physical purge must detach its references while the source timestamp is still
// readable. The FK rejects a concurrent capture instead of silently losing its clock.
export async function detachEvalSourcesForPurge(
  query: TransactionQuery,
  source: 'post' | 'rss',
  ids: readonly string[],
) {
  await scrubMatches(limit =>
    source === 'post'
      ? query(
          `/* detachEvalPosts */
     UPDATE eval_cases c SET source_post_id = NULL,
       source_deleted_at = COALESCE(c.source_deleted_at, p.deleted_at, CURRENT_TIMESTAMP)
     FROM posts p WHERE p.id = c.source_post_id AND c.id IN (
       SELECT id FROM eval_cases WHERE source_post_id = ANY($1::uuid[]) LIMIT $2
     )`,
          [ids, limit],
        )
      : query(
          `/* detachEvalItems */
     UPDATE eval_cases c SET source_rss_feed_item_id = NULL,
       source_deleted_at = COALESCE(c.source_deleted_at, i.deleted_at, CURRENT_TIMESTAMP)
     FROM rss_feed_items i WHERE i.id = c.source_rss_feed_item_id AND c.id IN (
       SELECT id FROM eval_cases WHERE source_rss_feed_item_id = ANY($1::uuid[]) LIMIT $2
     )`,
          [ids, limit],
        ),
  )
}

// Deleted rows leave the partial index. The next daily run resumes at the oldest remaining case.
export async function expireEvalCases(query: QueryExecutor = write, setId?: string) {
  const { expiryBatchSize } = getEvalConfig()
  const { rowCount } = await query(
    `/* expireEvalCases */
     DELETE FROM eval_cases c USING (
       SELECT id, source_deleted_at FROM eval_cases
       WHERE source_deleted_at <= CURRENT_TIMESTAMP - INTERVAL '90 days'
         AND ($2::uuid IS NULL OR eval_set_id = $2)
       ORDER BY source_deleted_at, id LIMIT $1
     ) due
     WHERE c.id = due.id AND c.source_deleted_at IS NOT DISTINCT FROM due.source_deleted_at
     RETURNING 1`,
    [expiryBatchSize, setId ?? null],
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

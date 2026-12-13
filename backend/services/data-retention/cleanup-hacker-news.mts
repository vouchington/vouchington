import sql from 'sql-template-strings'
import { enqueueHackerNewsFlagsBestEffort } from '@queues/hacker-news-flags/enqueues'
import {
  beginTransaction,
  registerPostCommitAction,
  withTransactionOptions,
  type TransactionQuery,
} from '@data-stores/psql'
import {
  getHackerNewsWorkLimit,
  hackerNewsWorkConfig,
} from '@services/urls/hacker-news-work-limits'
import { runBoundedBatches } from './run-bounded-batches.mts'

/** Refetchable facts expire by lookup time; deletion of URL identities never drives retention. */
export async function cleanupHackerNewsReferences(
  options: { now?: Date; query?: TransactionQuery; urlIds?: readonly string[] } = {},
) {
  await hackerNewsWorkConfig.waitForInitialization()
  const cutoff = new Date(
    (options.now ?? new Date()).getTime() - getHackerNewsWorkLimit('retention_days') * 86_400_000,
  )
  // no-mistakes-disable-next-line query-reached-per-item: Each page locks URL totals against refresh, then deletes their stories, comments and totals as sets under those locks.
  return runBoundedBatches(
    {
      batchSize: getHackerNewsWorkLimit('retention_batch_size'),
      maxBatches: getHackerNewsWorkLimit('retention_max_batches'),
    },
    async batchSize => {
      if (options.query) {
        return withTransactionOptions({ query: options.query }, query =>
          cleanupHackerNewsReferenceBatch(query, cutoff, batchSize, options.urlIds),
        )
      }
      await using query = await beginTransaction()
      const deleted = await cleanupHackerNewsReferenceBatch(
        query,
        cutoff,
        batchSize,
        options.urlIds,
      )
      await query.commit()
      return deleted
    },
  )
}

async function cleanupHackerNewsReferenceBatch(
  query: TransactionQuery,
  cutoff: Date,
  batchSize: number,
  urlIds?: readonly string[],
) {
  const statement = sql`/* selectExpiredHackerNewsReferences */
    SELECT url_id, (story_count > 0 OR comment_count > 0) AS present FROM url_hacker_news_totals
    WHERE looked_up_at < ${cutoff}`
  // Keep the scoped fixture predicate out of the scheduled sweep's generic plan.
  if (urlIds !== undefined) statement.append(sql` AND url_id = ANY(${[...urlIds]}::uuid[])`)
  // lock-reason: prevents: deleting stories or comments from a newer lookup; writer: replaceHackerNewsReferences locks url_hacker_news_totals before replacing its children.
  // If refresh takes the totals lock first, retention skips it or sees the newer lookup time.
  // A refresh that waits for retention recreates a complete fresh snapshot after deletion.
  statement.append(sql` ORDER BY looked_up_at, url_id LIMIT ${batchSize} FOR UPDATE SKIP LOCKED`)
  const page = await query<{ url_id: string; present: boolean }>(statement)
  const ids = page.rows.map(row => row.url_id)
  if (ids.length === 0) return 0
  // The refresh writer caps each child set. Delete it by the same bounded URL page as the totals.
  // Keep the arrays opaque to custom plans so the deletes use the URL keys.
  // ast-grep-ignore: no-three-sequential-awaits -- the locked snapshot is deleted on one transaction connection before its totals row is removed.
  await query(
    `/* deleteExpiredHackerNewsStories */
      -- no-mistakes-bound postgres-bounded-statements rows<=125000: retention_batch_size caps the page at 5000 URLs and stories_per_url caps each URL at 25 stories.
      DELETE FROM url_hacker_news_stories WHERE url_id = ANY((SELECT $1::uuid[])::uuid[])`,
    [ids],
  )
  await query(
    `/* deleteExpiredHackerNewsComments */
      -- no-mistakes-bound postgres-bounded-statements rows<=125000: retention_batch_size caps the page at 5000 URLs and comments_per_url caps each URL at 25 comments.
      DELETE FROM url_hacker_news_comments WHERE url_id = ANY((SELECT $1::uuid[])::uuid[])`,
    [ids],
  )
  await query(
    `/* deleteExpiredHackerNewsTotals */
      -- no-mistakes-bound postgres-bounded-statements rows<=5000: url_id is the primary key and the locked ids come from the retention_batch_size page (hacker-news-work-config hard max 5000).
      DELETE FROM url_hacker_news_totals WHERE url_id = ANY((SELECT $1::uuid[])::uuid[])`,
    [ids],
  )
  const changedIds = page.rows.flatMap(row => (row.present ? [row.url_id] : []))
  if (changedIds.length)
    registerPostCommitAction(query, async () => {
      await enqueueHackerNewsFlagsBestEffort(changedIds)
    })
  // Deleted rows are the persisted progress: the next tick starts at the oldest survivor.
  return ids.length
}

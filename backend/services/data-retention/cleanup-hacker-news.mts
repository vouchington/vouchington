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
import { hackerNewsReferenceMaxValues } from '@services/urls/hacker-news-reference-limits'
import { runBoundedBatches } from './run-bounded-batches.mts'

/** Refetchable facts expire by lookup time; deletion of URL identities never drives retention. */
export async function cleanupHackerNewsReferences(
  options: { now?: Date; query?: TransactionQuery; urlIds?: readonly string[] } = {},
) {
  await hackerNewsWorkConfig.waitForInitialization()
  const cutoff = new Date(
    (options.now ?? new Date()).getTime() - getHackerNewsWorkLimit('retention_days') * 86_400_000,
  )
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
  // lock-reason: prevents: deleting stories or comments from a newer lookup; writer: replaceHackerNewsReferences locks url_hacker_news_totals before replacing its children.
  // If refresh takes the totals lock first, retention skips it or sees the newer lookup time.
  // A refresh that waits for retention recreates a complete fresh snapshot after deletion.
  const page = await query<{ url_id: string; present: boolean }>(
    `/* selectExpiredHackerNewsReferences */
      SELECT url_id, (story_count > 0 OR comment_count > 0) AS present FROM url_hacker_news_totals
      WHERE looked_up_at < $1 AND ($3::uuid[] IS NULL OR url_id = ANY($3::uuid[]))
      ORDER BY looked_up_at, url_id LIMIT $2 FOR UPDATE SKIP LOCKED`,
    [cutoff, batchSize, urlIds ?? null],
  )
  const ids = page.rows.map(row => row.url_id)
  if (ids.length === 0) return 0
  // ast-grep-ignore: no-three-sequential-awaits -- the locked snapshot is deleted on one transaction connection before its totals row is removed.
  await query(
    `/* deleteExpiredHackerNewsStories */
      WITH candidates AS (
        SELECT url_id, hacker_news_item_id FROM url_hacker_news_stories
        WHERE url_id = ANY($1::uuid[])
        ORDER BY url_id, hacker_news_item_id LIMIT $2
      )
      DELETE FROM url_hacker_news_stories AS stories USING candidates
      WHERE stories.url_id = candidates.url_id
        AND stories.hacker_news_item_id = candidates.hacker_news_item_id
        -- Give the target scan the same URL bound as the candidate scan.
        AND stories.url_id = ANY($1::uuid[])`,
    [ids, batchSize * hackerNewsReferenceMaxValues.stories_per_url],
  )
  await query(
    `/* deleteExpiredHackerNewsComments */
      WITH candidates AS (
        SELECT url_id, hacker_news_item_id FROM url_hacker_news_comments
        WHERE url_id = ANY($1::uuid[])
        ORDER BY url_id, hacker_news_item_id LIMIT $2
      )
      DELETE FROM url_hacker_news_comments AS comments USING candidates
      WHERE comments.url_id = candidates.url_id
        AND comments.hacker_news_item_id = candidates.hacker_news_item_id
        -- Give the target scan the same URL bound as the candidate scan.
        AND comments.url_id = ANY($1::uuid[])`,
    [ids, batchSize * hackerNewsReferenceMaxValues.comments_per_url],
  )
  // Plan the selected page as one array value so custom plans also use the URL key.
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

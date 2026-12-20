import { beginTransaction, write } from '@data-stores/psql'
import { waitForBlockedTestWriters } from './postgres-lock-wait.mts'

export async function overlapTestFeedDeletion<T>(
  feedId: string,
  marker: string,
  start: () => Promise<T>,
) {
  await using query = await beginTransaction()
  await query('/* lockTestFeedForDeletion */ SELECT id FROM rss_feeds WHERE id = $1 FOR UPDATE', [
    feedId,
  ])
  await query(
    `/* markTestFeedForDeletion */ UPDATE rss_feeds SET deleted_at = CURRENT_TIMESTAMP,
    hard_delete_requested_at = CURRENT_TIMESTAMP WHERE id = $1`,
    [feedId],
  )
  const writer = Promise.allSettled([start()])
  try {
    await waitForBlockedTestWriters(query, marker, 1)
  } finally {
    await query.commit()
  }
  const [result] = await writer
  if (result.status === 'rejected') throw result.reason
}

export async function insertLateTestFeedSetting(feedId: string) {
  await write(
    `/* insertLateTestFeedSetting */ INSERT INTO rss_feed_setting_changes
    (rss_feed_id, change_type, is_enabled, reason) VALUES ($1, 'discoverability', false, 'Late setting')`,
    [feedId],
  )
}

export async function repointTestFeedCrawl(source: string, target: string) {
  await write(
    `/* repointTestFeedCrawl */ UPDATE rss_feed_crawls SET rss_feed_id = $2
    WHERE rss_feed_id = $1 AND id > $1`,
    [source, target],
  )
}

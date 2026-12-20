import { beginTransaction, write } from '@data-stores/psql'
import { waitForBlockedTestWriters } from './postgres-lock-wait.mts'

export async function raceFeedSettingAppends(
  feedId: string,
  first: () => Promise<void>,
  second: () => Promise<void>,
) {
  // SHARE admits both FK checks but pauses both projections. On release each
  // writer still holds KEY SHARE, which blocks UPDATE but allows NO KEY UPDATE.
  await using holder = await beginTransaction()
  await holder('/* holdFeedForSettings */ SELECT id FROM rss_feeds WHERE id = $1 FOR SHARE', [
    feedId,
  ])
  // Stop polling on the first writer error, before a blocked peer times out.
  const failure = new AbortController()
  const observe = (append: () => Promise<void>) =>
    append().catch((err: unknown) => failure.abort(err))
  const writers = [observe(first)]
  try {
    await waitForBlockedTestWriters(holder, 'insertRssFeedSettingChange', 1, failure.signal)
    writers.push(observe(second))
    await waitForBlockedTestWriters(holder, 'insertRssFeedSettingChange', 2, failure.signal)
  } finally {
    await holder.commit()
    await Promise.all(writers)
  }
  failure.signal.throwIfAborted()

  const { rows } = await write(
    `/* projectedFeedSettings */
     SELECT change_type, latest, projected FROM (
       SELECT DISTINCT ON (c.change_type) c.id, c.change_type, c.is_enabled AS latest,
       CASE WHEN c.change_type = 'enablement' THEN f.is_enabled ELSE f.is_discoverable END AS projected
     FROM rss_feeds f JOIN rss_feed_setting_changes c ON c.rss_feed_id = f.id
     WHERE f.id = $1 ORDER BY c.change_type, c.id DESC
     ) settings ORDER BY id`,
    [feedId],
  )
  return rows
}

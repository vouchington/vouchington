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
  const a = first()
  await waitForBlockedTestWriters(holder, 'insertRssFeedSettingChange', 1)
  const both = Promise.allSettled([a, second()])
  await waitForBlockedTestWriters(holder, 'insertRssFeedSettingChange', 2)
  await holder.commit()
  for (const result of await both) if (result.status === 'rejected') throw result.reason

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

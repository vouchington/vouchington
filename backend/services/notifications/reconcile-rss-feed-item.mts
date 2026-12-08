import {
  type ReconcileNotificationsOptions,
  reconcileNotificationBatches,
} from './reconcile-batches.mts'
import { insertRssFeedItemNotificationBatch } from './reconcile-rss-feed-item-writes.mts'
import {
  reconcileRssFeedItemContentNotificationVisibility,
  type ContentVisibilityCursor,
  type ContentVisibilityPage,
} from './content-visibility-writes.mts'
import { reconcileMembershipNotificationVisibility } from './membership-visibility-writes.mts'
import { getRssFeedItemNotificationSnapshot } from './reconcile-rss-feed-item-snapshot.mts'
export async function reconcileNotificationsForRssFeedItem(
  rssFeedItemId: string,
  options: ReconcileNotificationsOptions = {},
) {
  const item = await getRssFeedItemNotificationSnapshot(rssFeedItemId)
  if (!item) {
    const visibility = await reconcileRssFeedItemContentNotificationVisibility(rssFeedItemId)
    return {
      created: 0,
      pruned: visibility.pruned,
      nextVisibilityCursor: visibility.nextCursor,
    }
  }
  // no-mistakes-disable-next-line query-reached-per-item: capped cursor batches up to one recipient page; each insert needs the previous batch's last user id
  const reconciled = await reconcileNotificationBatches(
    page => insertRssFeedItemNotificationBatch(item, page),
    options,
  )
  if (options.afterUserId) return reconciled
  const visibility = await reconcileRssFeedItemContentNotificationVisibility(rssFeedItemId)
  const membership = await reconcileRssFeedItemMembershipVisibility(rssFeedItemId)
  return {
    ...reconciled,
    pruned: reconciled.pruned + visibility.pruned + membership.pruned,
    nextVisibilityCursor: visibility.nextCursor,
    nextMembershipCursor: membership.nextCursor,
  }
}

/** A membership continuation reads source and recipient eligibility again for its target page. */
export async function reconcileRssFeedItemMembershipVisibility(
  rssFeedItemId: string,
  after?: ContentVisibilityCursor,
): Promise<ContentVisibilityPage> {
  const item = await getRssFeedItemNotificationSnapshot(rssFeedItemId)
  if (!item) return { updated: 0, pruned: 0 }
  return reconcileMembershipNotificationVisibility({
    kind: 'rss',
    item,
    after,
  })
}

import {
  type ReconcileNotificationsOptions,
  reconcileNotificationBatches,
  resolveReconcileRecipientPageSize,
} from './reconcile-batches.mts'
import { insertRssFeedItemNotificationBatch } from './reconcile-rss-feed-item-writes.mts'
import {
  reconcileRssFeedItemContentNotificationVisibility,
  type ContentVisibilityCursor,
  type ContentVisibilityPage,
} from './content-visibility-writes.mts'
import { reconcileMembershipNotificationVisibility } from './membership-visibility-writes.mts'
import {
  getRssFeedItemNotificationSnapshot,
  selectRssFeedItemNotificationRecipientPage,
} from './reconcile-rss-feed-item-snapshot.mts'
export async function reconcileNotificationsForRssFeedItem(
  rssFeedItemId: string,
  options: ReconcileNotificationsOptions = {},
) {
  const pageSize = resolveReconcileRecipientPageSize(options.pageSize)
  const item = await selectRssFeedItemNotificationRecipientPage(rssFeedItemId, {
    afterUserId: options.afterUserId ?? null,
    limit: pageSize,
  })
  if (!item) {
    const visibility = await reconcileRssFeedItemContentNotificationVisibility(rssFeedItemId)
    return {
      created: 0,
      pruned: visibility.pruned,
      nextVisibilityCursor: visibility.nextCursor,
    }
  }
  let offset = 0
  // no-mistakes-disable-next-line query-reached-per-item: each independent write covers one bounded slice of the selected recipient page
  const reconciled = await reconcileNotificationBatches(
    ({ limit }) => {
      const recipientIds = item.recipient_ids.slice(offset, offset + limit)
      offset += recipientIds.length
      return insertRssFeedItemNotificationBatch(item, recipientIds)
    },
    { ...options, pageSize },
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

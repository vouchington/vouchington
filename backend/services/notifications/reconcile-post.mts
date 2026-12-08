import onError from '@modules/on-error'
import {
  type ReconcileNotificationsOptions,
  type ReconcileNotificationsResult,
  reconcileNotificationBatches,
} from './reconcile-batches.mts'
import { insertPostNotificationBatch } from './reconcile-post-writes.mts'
import { getPostNotificationSnapshot } from './reconcile-post-snapshot.mts'
import {
  reconcilePostContentNotificationVisibility,
  type ContentVisibilityCursor,
  type ContentVisibilityPage,
} from './content-visibility-writes.mts'
import { reconcileMembershipNotificationVisibility } from './membership-visibility-writes.mts'

type ReconcilePostNotificationsResult = ReconcileNotificationsResult
export async function reconcileNotificationsForPost(
  postId: string,
  options: ReconcileNotificationsOptions = {},
): Promise<ReconcilePostNotificationsResult> {
  try {
    const post = await getPostNotificationSnapshot(postId)
    if (!post) {
      const visibility = await reconcilePostContentNotificationVisibility(postId)
      return { created: 0, pruned: visibility.pruned, nextVisibilityCursor: visibility.nextCursor }
    }

    // no-mistakes-disable-next-line query-reached-per-item: capped cursor batches up to one recipient page; each insert needs the previous batch's last user id
    const reconciled = await reconcileNotificationBatches(
      page => insertPostNotificationBatch(post, page),
      options,
    )
    if (options.afterUserId) return reconciled
    const visibility = await reconcilePostContentNotificationVisibility(postId)
    const membership = await reconcilePostMembershipVisibility(postId)
    return {
      ...reconciled,
      pruned: reconciled.pruned + visibility.pruned + membership.pruned,
      nextVisibilityCursor: visibility.nextCursor,
      nextMembershipCursor: membership.nextCursor,
    }
  } catch (err) {
    if (err instanceof Error) {
      const enrichedError = err as Error & {
        tags?: Record<string, string | number | boolean>
        extra?: Record<string, unknown>
      }
      enrichedError.tags = {
        service: 'notifications',
        operation: 'reconcileNotificationsForPost',
      }
      enrichedError.extra = { postId }
      onError(enrichedError)
    }
    throw err
  }
}

/** A membership continuation reads source and recipient eligibility again for its target page. */
export async function reconcilePostMembershipVisibility(
  postId: string,
  after?: ContentVisibilityCursor,
): Promise<ContentVisibilityPage> {
  const post = await getPostNotificationSnapshot(postId)
  if (!post) return { updated: 0, pruned: 0 }
  return reconcileMembershipNotificationVisibility({
    kind: 'post',
    post,
    after,
  })
}

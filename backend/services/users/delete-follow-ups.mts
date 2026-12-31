import { userTag } from '@ts-shared/cache/cache-tags'
import {
  revokeSessionKeys,
  revokeUserSessionsBefore,
} from '@services/jwt-session/session-revocation-keys'
import { settleUserDeletionOperations } from './settle-deletion-operations.mts'
import onError from '@modules/on-error'
import { runSequentially } from '@modules/utils/run-sequentially'
import { enqueueUserDeletion } from '@queues/account-lifecycle/enqueues/user-deletions'
import { enqueueFarewellBestEffort } from '@queues/activitypub/enqueues/publishing'
import { enqueueReconcileMediaDeliveryRegistry } from '@queues/notifications/enqueues'
import { advanceAnonymousCacheGeneration } from '@services/entity-cache/anonymous-cache-generation'
import { invalidate } from '@services/entity-cache/invalidate'
import { purgeCacheTags } from '@services/entity-cache/purge'
import { LEGAL_REMOVAL_TAG } from '@services/entity-cache/legal-removal'
import { invalidateRssSnapshotsForLegalRemoval } from '@services/entity-cache/rss-snapshot-generation'
import {
  completeUserDeletionExternalWorks,
  type createUserDeletionRequest,
  type UserDeletionAttempt,
} from '@services/user-deletions'
import { enqueueDeleteUserBookmarkBloomFilterBestEffort } from './enqueue-delete-user-bookmark-bloom-filter.mts'
import type { UserDeletionTarget } from './delete-row-locks.mts'

/** What the privacy fence committed, for the work that follows it. */
export type UserErasure = {
  userId: string
  deletion: {
    request: Awaited<ReturnType<typeof createUserDeletionRequest>>
    target: UserDeletionTarget
  }
  sessions: string[]
}

export function getUserDeletionCacheTags(target: UserDeletionTarget): string[] {
  return [
    LEGAL_REMOVAL_TAG,
    userTag(target.id),
    ...(target.username ? [userTag(target.username)] : []),
  ]
}

async function attemptImmediateUserDeletionCacheEviction(
  requestId: string,
  target: UserDeletionTarget,
): Promise<void> {
  const tags = getUserDeletionCacheTags(target)
  try {
    // Best effort: the durable legal-removal row repeats both namespace advances until it succeeds.
    await runSequentially([
      () => invalidateRssSnapshotsForLegalRemoval(),
      () => advanceAnonymousCacheGeneration(),
      () => purgeCacheTags(tags),
      () =>
        settleUserDeletionOperations(
          [
            completeUserDeletionExternalWorks(
              requestId,
              'cloudflare-cache-tag',
              tags.filter(tag => tag !== LEGAL_REMOVAL_TAG),
            ),
          ],
          'User deletion cache receipts failed',
        ),
    ])
  } catch (err) {
    onError(err instanceof Error ? err : new Error(String(err)))
  }
}

/**
 * Accelerates background erasure after the fence commits. PostgreSQL recovery owns correctness if
 * either cache eviction or initial enqueue fails.
 */
export async function finishUserDeletion({
  userId,
  deletion,
  sessions,
}: UserErasure): Promise<UserDeletionAttempt> {
  await settleUserDeletionOperations(
    [
      revokeSessionKeys(sessions),
      revokeUserSessionsBefore(userId),
      invalidate.usersWithMetrics(deletion.target.id, deletion.target.username),
      // The fence nulled the username that cached communities embed as their owner.
      invalidate.communitiesOwnedBy(deletion.target.id),
      attemptImmediateUserDeletionCacheEviction(deletion.request.id, deletion.target),
    ],
    'User deletion follow-ups failed',
  )
  await Promise.all([
    enqueueDeleteUserBookmarkBloomFilterBestEffort(userId),
    enqueueFarewellBestEffort(userId),
  ])
  // Delivery denial is post-commit: the scheduled reconciliation repairs a missed enqueue.
  try {
    await enqueueReconcileMediaDeliveryRegistry()
  } catch (err) {
    onError(err instanceof Error ? err : new Error(String(err)))
  }
  try {
    await enqueueUserDeletion({
      requestId: deletion.request.id,
      processingAttemptId: deletion.request.processingAttemptId,
    })
  } catch (err) {
    onError(err instanceof Error ? err : new Error(String(err)))
  }
  return {
    requestId: deletion.request.id,
    processingAttemptId: deletion.request.processingAttemptId,
  }
}

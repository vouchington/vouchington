import onError from '@modules/on-error'
import { getContentVisibilityPageLimit, getNotificationsWorkLimit } from './work-limits.mts'

export type CreatedNotification = { user_id: string; id: string }
export const FIRST_RECIPIENT_UUID = '00000000-0000-0000-0000-000000000000'

export type RecipientBatchRow = { user_id: string; id: string | null }

export type ReconcileNotificationsOptions = {
  batchSize?: number
  /** Recipients per job; defaults to the `reconcile_recipient_page_size` work limit. */
  pageSize?: number
  /** The last recipient of the previous page; absent for the first page. */
  afterUserId?: string
  onCreatedNotifications?: (createdNotifications: CreatedNotification[]) => Promise<void> | void
}

/** The keyset slice of recipients one job owns: ids after `afterUserId`, at most `limit`. */
export type RecipientPage = { afterUserId: string | null; limit: number }

export function recipientScope(mode: 'first' | 'continuation' | 'membership'): string {
  switch (mode) {
    case 'first':
      return 'AND rel.subject_id >= $2'
    case 'continuation':
      return 'AND rel.subject_id > $2'
    case 'membership':
      return 'AND rel.subject_id = ANY(ARRAY(SELECT user_id FROM membership_targets))'
  }
}

export type ReconcileNotificationsResult = {
  created: number
  pruned: number
  nextVisibilityCursor?: { userId: string; notificationId: string }
  nextMembershipCursor?: { userId: string; notificationId: string }
  /** Present only when a full page may be followed by more recipients. */
  nextAfterUserId?: string
}

export function resolveReconcileRecipientPageSize(
  pageSize = getNotificationsWorkLimit('reconcile_recipient_page_size'),
): number {
  if (!Number.isInteger(pageSize) || pageSize <= 0) {
    throw new Error('pageSize must be a positive integer')
  }
  return pageSize
}

export async function reconcileNotificationBatches(
  insertBatch: (page: RecipientPage) => Promise<RecipientBatchRow[]>,
  options: ReconcileNotificationsOptions = {},
): Promise<ReconcileNotificationsResult> {
  const DEFAULT_RECONCILE_BATCH_SIZE = getNotificationsWorkLimit('reconcile_batch_size')
  const requestedBatchSize = options.batchSize ?? DEFAULT_RECONCILE_BATCH_SIZE
  if (!Number.isInteger(requestedBatchSize) || requestedBatchSize <= 0) {
    throw new Error('batchSize must be a positive integer')
  }
  // The insert path also restores system-pruned subscription rows on conflict.
  const batchSize = Math.min(requestedBatchSize, getContentVisibilityPageLimit())
  const pageSize = resolveReconcileRecipientPageSize(options.pageSize)
  let afterUserId = options.afterUserId ?? null
  let recipients = 0
  let created = 0
  const createdNotifications: CreatedNotification[] = []
  let writeFailure: { error: unknown } | undefined
  try {
    while (recipients < pageSize) {
      const limit = Math.min(batchSize, pageSize - recipients)
      // oxlint-disable-next-line no-await-in-loop -- each statement returns the cursor for the next batch
      const rows = await insertBatch({ afterUserId, limit })
      for (const { user_id, id } of rows) {
        if (id === null) continue
        created++
        if (options.onCreatedNotifications) createdNotifications.push({ user_id, id })
      }
      recipients += rows.length
      afterUserId = rows.at(-1)?.user_id ?? afterUserId
      if (rows.length < limit) break
    }
  } catch (err) {
    writeFailure = { error: err }
  }

  // Every returned batch has committed and released its connection, even on a partial page.
  try {
    if (options.onCreatedNotifications) {
      for (let offset = 0; offset < createdNotifications.length; offset += batchSize) {
        // oxlint-disable-next-line no-await-in-loop -- the callback applies backpressure between delivery batches
        await options.onCreatedNotifications(createdNotifications.slice(offset, offset + batchSize))
      }
    }
  } catch (err) {
    if (!writeFailure) throw err
    onError(
      new Error('Failed to enqueue pushes for a partially committed notification page', {
        cause: err,
      }),
    )
  }
  if (writeFailure) throw writeFailure.error
  return {
    created,
    pruned: 0,
    ...(recipients === pageSize && afterUserId ? { nextAfterUserId: afterUserId } : {}),
  }
}

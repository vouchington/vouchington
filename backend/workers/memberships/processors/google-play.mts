import { isStoreSweepOverDepthLimit } from './store-sweep-depth.mts'
import type { MembershipsJobPayloads } from '@queues/memberships/types'
import {
  enqueueContinueRecoverGooglePlayActiveSources,
  enqueueBulkAcknowledgeGooglePlayPurchases,
  enqueueBulkProcessGooglePlayNotifications,
  enqueueBulkReconcileGooglePlayActiveSources,
} from '@queues/memberships/enqueues'
import {
  acknowledgeGooglePlayPurchase,
  findDueGooglePlayAcknowledgementIds,
  advanceGooglePlayAcknowledgementRecoveryCursor,
  findRecoverableGooglePlayNotificationJobs,
  advanceGooglePlayNotificationRecoveryCursor,
  findRecoverableGooglePlayActiveSourceJobs,
  advanceGooglePlayActiveSourceRecoveryCursor,
  reconcileGooglePlayActiveSource,
  reconcileGooglePlayRtdnNotification,
  isGooglePlayApiConfigured,
} from '@services/memberships/google'
// Ungated: the notification webhook verifies pushes against these keys whatever the store switch says.
export { refreshConfiguredGoogleOidcTrustMaterial } from '@services/memberships/google'

export async function processGooglePlayNotification(data: { evidenceId: string }): Promise<void> {
  await reconcileGooglePlayRtdnNotification({
    evidenceId: data.evidenceId,
  })
}

// Ungated: a stored notification can carry a refund for an existing purchase.
export async function recoverGooglePlayNotifications(): Promise<void> {
  const batch = await findRecoverableGooglePlayNotificationJobs()
  await enqueueBulkProcessGooglePlayNotifications(batch.notifications)
  // Advance the cursor only after every notification job above has been admitted.
  return advanceGooglePlayNotificationRecoveryCursor(batch)
}

// The recovery sweeps below run whatever the store switch says: they keep existing purchases up to
// date. Without a service account they could only queue work that cannot run.
export async function recoverGooglePlayActiveSources(
  { continuation }: MembershipsJobPayloads['recoverGooglePlayActiveSources'] = {},
  query?: Parameters<typeof findRecoverableGooglePlayActiveSourceJobs>[0],
): Promise<void> {
  if (!isGooglePlayApiConfigured()) return
  if (await isStoreSweepOverDepthLimit()) return
  const batch = await findRecoverableGooglePlayActiveSourceJobs(query)
  // An hourly run can advance or finish the sweep before a waiting continuation runs.
  if (
    continuation &&
    (batch.previousCursor !== continuation.after ||
      batch.previousUpperBound !== continuation.through)
  )
    return
  await enqueueBulkReconcileGooglePlayActiveSources(batch.sourceIds.map(sourceId => ({ sourceId })))
  // Checkpoint this source page only after its reconciliation jobs are admitted.
  const advanced = await advanceGooglePlayActiveSourceRecoveryCursor(batch, query)
  if (advanced && !batch.completesSweep && batch.nextCursor && batch.sweepUpperBound)
    await enqueueContinueRecoverGooglePlayActiveSources(batch.nextCursor, batch.sweepUpperBound)
}

export async function processGooglePlayActiveSource(data: { sourceId: string }): Promise<void> {
  await reconcileGooglePlayActiveSource({
    sourceId: data.sourceId,
  })
}

export async function processGooglePlayAcknowledgement(data: {
  acknowledgementId: string
}): Promise<void> {
  await acknowledgeGooglePlayPurchase({
    acknowledgementId: data.acknowledgementId,
  })
}

export async function recoverGooglePlayAcknowledgements(): Promise<void> {
  if (!isGooglePlayApiConfigured()) return
  const batch = await findDueGooglePlayAcknowledgementIds()
  await enqueueBulkAcknowledgeGooglePlayPurchases(
    batch.acknowledgementIds.map(acknowledgementId => ({ acknowledgementId })),
  )
  // Checkpoint this page only after its acknowledgement jobs are admitted.
  return advanceGooglePlayAcknowledgementRecoveryCursor(batch)
}

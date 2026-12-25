import {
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
import { isStoreBillingEnabled } from '@services/memberships/purchase-controls'

export async function processGooglePlayNotification(data: { evidenceId: string }): Promise<void> {
  await reconcileGooglePlayRtdnNotification({
    evidenceId: data.evidenceId,
  })
}

export async function recoverGooglePlayNotifications(): Promise<void> {
  if (!(await isStoreBillingEnabled('google_play'))) return
  const batch = await findRecoverableGooglePlayNotificationJobs()
  await enqueueBulkProcessGooglePlayNotifications(batch.notifications)
  // Advance the cursor only after every notification job above has been admitted.
  return advanceGooglePlayNotificationRecoveryCursor(batch)
}

// The recovery sweeps below run whatever the store switch says: they keep existing purchases up to
// date. Without a service account they could only queue work that cannot run.
export async function recoverGooglePlayActiveSources(): Promise<void> {
  if (!isGooglePlayApiConfigured()) return
  const batch = await findRecoverableGooglePlayActiveSourceJobs()
  await enqueueBulkReconcileGooglePlayActiveSources(batch.sourceIds.map(sourceId => ({ sourceId })))
  // Checkpoint this source page only after its reconciliation jobs are admitted.
  return advanceGooglePlayActiveSourceRecoveryCursor(batch)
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

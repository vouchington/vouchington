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
  refreshConfiguredGoogleOidcTrustMaterial,
} from '@services/memberships/google'
import { isStoreBillingEnabled } from '@services/memberships/purchase-controls'

/**
 * The webhook verifies Pub/Sub pushes against these cached keys, so they are refreshed whenever push
 * authentication is configured, even while Google Play billing is off.
 */
export async function refreshGooglePlayOidcTrust(): Promise<void> {
  const webhookConfigured = Boolean(
    process.env.GOOGLE_PLAY_PUBSUB_AUDIENCE?.trim() &&
    process.env.GOOGLE_PLAY_PUBSUB_SERVICE_ACCOUNT_EMAIL?.trim(),
  )
  if (!webhookConfigured && !(await isStoreBillingEnabled('google_play'))) return
  await refreshConfiguredGoogleOidcTrustMaterial()
}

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

export async function recoverGooglePlayActiveSources(): Promise<void> {
  if (!(await isStoreBillingEnabled('google_play'))) return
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
  if (!(await isStoreBillingEnabled('google_play'))) return
  const batch = await findDueGooglePlayAcknowledgementIds()
  await enqueueBulkAcknowledgeGooglePlayPurchases(
    batch.acknowledgementIds.map(acknowledgementId => ({ acknowledgementId })),
  )
  // Checkpoint this page only after its acknowledgement jobs are admitted.
  return advanceGooglePlayAcknowledgementRecoveryCursor(batch)
}

import {
  enqueueBulkReconcileMicrosoftStoreSources,
  enqueueContinueRecoverMicrosoftStoreSources,
} from '@queues/memberships/enqueues'
import {
  advanceMicrosoftStoreSourceRecoveryCursor,
  findRecoverableMicrosoftStoreSourceJobs,
  reconcileMicrosoftStoreSource,
} from '@services/memberships/microsoft'
import { isStoreBillingEnabled } from '@services/memberships/purchase-controls'

export async function recoverMicrosoftStoreSources(): Promise<void> {
  if (!(await isStoreBillingEnabled('microsoft_store'))) return
  // ast-grep-ignore: no-three-sequential-awaits -- stable reconciliation jobs for the source page must finish enqueue admission before CAS advances its recovery cursor, so recovery never checkpoints unqueued source ids
  const batch = await findRecoverableMicrosoftStoreSourceJobs()
  await enqueueBulkReconcileMicrosoftStoreSources(batch.sourceIds.map(sourceId => ({ sourceId })))
  const advanced = await advanceMicrosoftStoreSourceRecoveryCursor(batch)
  if (advanced && !batch.completesSweep) await enqueueContinueRecoverMicrosoftStoreSources()
}

export async function processMicrosoftStoreSource(data: { sourceId: string }): Promise<void> {
  await reconcileMicrosoftStoreSource({ sourceId: data.sourceId })
}

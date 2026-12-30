import { isStoreSweepOverDepthLimit } from './store-sweep-depth.mts'
import {
  enqueueBulkReconcileMicrosoftStoreSources,
  enqueueContinueRecoverMicrosoftStoreSources,
} from '@queues/memberships/enqueues'
import {
  advanceMicrosoftStoreSourceRecoveryCursor,
  findRecoverableMicrosoftStoreSourceJobs,
  isMicrosoftStoreApiConfigured,
  renewAndReconcileMicrosoftStoreSource,
} from '@services/memberships/microsoft'

// Runs whatever the store switch says: there is no Microsoft notification, so only this sweep sees a
// refund. Without credentials it could only queue work that cannot run.
export async function recoverMicrosoftStoreSources(): Promise<void> {
  if (!isMicrosoftStoreApiConfigured()) return
  if (await isStoreSweepOverDepthLimit()) return
  // ast-grep-ignore: no-three-sequential-awaits -- stable reconciliation jobs for the source page must finish enqueue admission before CAS advances its recovery cursor, so recovery never checkpoints unqueued source ids
  const batch = await findRecoverableMicrosoftStoreSourceJobs()
  await enqueueBulkReconcileMicrosoftStoreSources(batch.sourceIds.map(sourceId => ({ sourceId })))
  const advanced = await advanceMicrosoftStoreSourceRecoveryCursor(batch)
  if (advanced && !batch.completesSweep) await enqueueContinueRecoverMicrosoftStoreSources()
}

export async function processMicrosoftStoreSource(data: { sourceId: string }): Promise<void> {
  await renewAndReconcileMicrosoftStoreSource({ sourceId: data.sourceId })
}

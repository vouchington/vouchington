import { beginTransaction, read, write, writePool, withTransactionOptions } from '@data-stores/psql'
import sql from 'sql-template-strings'
import type { TransactionQuery } from '@data-stores/psql/types'
import { reconcileDeliveryRepairMarkers } from '../../services/media-delivery-safety/delivery-repair-markers.mts'
import { syncImageSurfacePlacement } from '../../services/media-delivery-safety/surface-placement-sync.mts'

/** Real autocommit executor for rejecting authority calls without a retained transaction. */
export const testDeliveryAutocommitQuery = write

export async function withTestDeliveryBorrowedClient(
  query: TransactionQuery,
  operation: (query: TransactionQuery) => Promise<void>,
): Promise<void> {
  await withTransactionOptions({ client: query.client }, operation)
}

export async function withTestDeliveryReusedClient(
  operation: (
    run: (operation: (query: TransactionQuery) => Promise<void>) => Promise<void>,
  ) => Promise<void>,
): Promise<void> {
  const client = await writePool.connect()
  try {
    await operation(callback => withTransactionOptions({ client }, callback))
  } finally {
    client.release()
  }
}

export async function createTestDeliverySavepoint(query: TransactionQuery): Promise<void> {
  await query(sql`/* createTestDeliverySavepoint */ SAVEPOINT delivery_admission_test`)
}

export async function rollbackTestDeliverySavepoint(query: TransactionQuery): Promise<void> {
  await query(
    sql`/* rollbackTestDeliverySavepoint */ ROLLBACK TO SAVEPOINT delivery_admission_test`,
  )
}

export async function flagTestDeliveryImageInTransaction(
  query: TransactionQuery,
  imageId: string,
): Promise<void> {
  await query(
    sql`/* flagTestDeliveryImageInTransaction */ UPDATE images SET is_flagged_by_openai_omni_moderation = TRUE WHERE id = ${imageId}`,
  )
}

export async function setTestDeliveryUserImageInTransaction(
  query: TransactionQuery,
  userId: string,
  imageId: string,
): Promise<void> {
  await syncImageSurfacePlacement(
    { surfaceKind: 'user-profile-image', userId },
    imageId,
    userId,
    query,
  )
  await query(
    sql`/* setTestDeliveryUserImageInTransaction */ UPDATE users SET profile_image_id = ${imageId} WHERE id = ${userId}`,
  )
}

export async function testDeliveryTransactionIsBlockingAdmission(pid: number): Promise<boolean> {
  const { rows } = await read<{
    blocked: boolean
  }>(sql`/* testDeliveryTransactionIsBlockingAdmission */
    SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE ${pid} = ANY(pg_blocking_pids(pid))
      AND query LIKE '%lockImageAssetAdmission%') AS blocked
  `)
  return rows[0]!.blocked
}

export async function getTestDeliveryRepairMarker(
  mediaDeliveryRegistryRecordId: string,
): Promise<string | null> {
  const { rows } = await read<{ marker_token: string }>(
    sql`/* getTestDeliveryRepairMarker */
    SELECT marker_token FROM media_delivery_repair_markers WHERE media_delivery_registry_record_id = ${mediaDeliveryRegistryRecordId}
  `,
  )
  return rows[0]?.marker_token ?? null
}

export async function getTestDeliveryTransactionPid(query: TransactionQuery): Promise<number> {
  const { rows } = await query<{ pid: number }>(
    sql`/* getTestDeliveryTransactionPid */ SELECT pg_backend_pid() AS pid`,
  )
  return rows[0]!.pid
}

export async function testDeliveryTransactionIsWaitingForLock(pid: number): Promise<boolean> {
  const { rows } = await read<{
    waiting: boolean
  }>(sql`/* testDeliveryTransactionIsWaitingForLock */
    SELECT wait_event_type = 'Lock' AS waiting FROM pg_stat_activity WHERE pid = ${pid}
  `)
  return rows[0]?.waiting ?? false
}

export async function advanceTestDeliveryPlacementRevision(
  query: TransactionQuery,
  placementId: string,
): Promise<number> {
  const { rows } = await query<{ revision: number }>(
    sql`/* advanceTestDeliveryPlacementRevision */
    UPDATE media_placements SET revision = revision + 1, copyright_withheld_at = CURRENT_TIMESTAMP
    WHERE id = ${placementId} RETURNING revision
  `,
  )
  return rows[0]!.revision
}

export async function withholdTestMediaPlacement(placementId: string): Promise<void> {
  await using transaction = await beginTransaction()
  await advanceTestDeliveryPlacementRevision(transaction, placementId)
  await transaction.commit()
}

/** Invokes the production exact-marker primitive using only a persisted owned fixture. */
export async function reconcileTestDeliveryRepairMarker(
  mediaDeliveryRegistryRecordId: string,
): Promise<void> {
  const { rows } = await read<Parameters<typeof reconcileDeliveryRepairMarkers>[0][number]>(sql`
    /* reconcileTestDeliveryRepairMarker */
    SELECT media_delivery_registry_record_id, marker_token
    FROM media_delivery_repair_markers WHERE media_delivery_registry_record_id = ${mediaDeliveryRegistryRecordId}
  `)
  if (!rows[0]) throw new Error('Owned delivery repair marker missing')
  await reconcileDeliveryRepairMarkers([rows[0]])
}

import { runSequentially } from '@modules/utils/run-sequentially'
import type { OwnedTransaction } from '@data-stores/psql'
import { scheduleMediaUpload } from '@services/images/media-uploads'
import sql from 'sql-template-strings'
import type { LockedCopyrightActionDelivery } from './action-delivery-locking-types.mts'
import { lockCopyrightPlacementTransitions } from './action-delivery-placement-locking.mts'
import {
  beginCopyrightRestorePreparation,
  commitCopyrightPreparationOutcome,
} from './action-delivery-preparation-admission.mts'
import {
  authorizeRestoreBeforeDelivery,
  completeUnavailableRestore,
  retainRestoreWhenOtherRestrictionsActive,
} from './action-delivery-restore.mts'
import {
  completeCopyrightActionIntentInTransaction,
  hasCopyrightActionBlocker,
  insertCopyrightActionLifecycleEvent,
} from './action-delivery-state.mts'
import { syncCopyrightIncidentsAfterStatutoryRestoreInTransaction } from './statutory-restoration-incidents.mts'

/** No edge or cache exists for private objects. The decision and legal event commit together. */
export async function applyPrivateUploadAction(
  intentId: string,
  legal: LockedCopyrightActionDelivery,
  now: Date,
  query: OwnedTransaction,
): Promise<'applied' | 'stale' | 'blocked' | 'not_claimed'> {
  const input = { intentId, legal, now, query }
  if (legal.action === 'withhold')
    await lockCopyrightPlacementTransitions([legal.placement_id], query)
  const { rows } = await query<{ revision: number; retired: boolean; withheld: boolean }>(sql`
    /* readPrivateUploadPlacement */
    SELECT revision, retired_at IS NOT NULL AS retired, copyright_withheld_at IS NOT NULL AS withheld
    FROM media_placements WHERE id = ${legal.media_upload_id} AND id = ${legal.placement_id}
  `)
  const placement = rows[0]
  const restore = legal.action === 'restore'
  const alreadyApplied =
    !restore && placement?.withheld && placement.revision === legal.expected_placement_revision + 1
  const unavailable = restore && placement?.retired
  const complete = (outcome: 'stale' | 'blocked' | 'completed', failureMessage?: string) =>
    completeCopyrightActionIntentInTransaction({
      intentId,
      leaseToken: legal.lease_token,
      outcome,
      completedAt: now,
      failureMessage,
      query,
    })
  if (
    !placement ||
    (!unavailable &&
      (placement.retired ||
        (!alreadyApplied && placement.revision !== legal.expected_placement_revision)))
  ) {
    await complete('stale', 'Upload placement changed before the decision.')
    return commitCopyrightPreparationOutcome(query, 'stale')
  }
  if (await hasCopyrightActionBlocker(legal, now, query)) {
    await complete('blocked', 'A current copyright restriction or hold blocks the decision.')
    return commitCopyrightPreparationOutcome(query, 'blocked')
  }
  if (restore) {
    const refreshed = await beginCopyrightRestorePreparation(
      legal,
      intentId,
      unavailable ? 'restoration_unavailable' : 'restoration_authorized_pending_delivery',
      query,
    )
    if (!refreshed) return 'not_claimed'
    if (unavailable) {
      await completeUnavailableRestore(input)
      // Recovery only selects a due row. Commit the schedule with the placement change.
      await scheduleMediaUpload(legal.placement_id, { query })
      return commitCopyrightPreparationOutcome(query, 'applied')
    }
    if (await retainRestoreWhenOtherRestrictionsActive(input)) {
      await scheduleMediaUpload(legal.placement_id, { query })
      return commitCopyrightPreparationOutcome(query, 'applied')
    }
    await authorizeRestoreBeforeDelivery(input)
  }
  if (placement.withheld === restore)
    await query(sql`/* applyPrivateUploadAction */
      UPDATE media_placements SET copyright_withheld_at = ${restore ? null : now}, revision = revision + 1
      WHERE id = ${legal.placement_id} AND revision = ${placement.revision}`)
  await runSequentially([
    () =>
      insertCopyrightActionLifecycleEvent(
        legal,
        intentId,
        restore ? 'placement_restored' : 'placement_withheld',
        query,
      ),
    () => complete('completed'),
    () => syncCopyrightIncidentsAfterStatutoryRestoreInTransaction(legal, query),
  ])
  await scheduleMediaUpload(legal.placement_id, { query })
  return commitCopyrightPreparationOutcome(query, 'applied')
}

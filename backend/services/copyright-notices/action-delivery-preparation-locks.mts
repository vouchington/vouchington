import type { OwnedTransaction } from '@data-stores/psql'
import type { LockedCopyrightActionDelivery } from './action-delivery-locking-types.mts'
import { lockCopyrightRepeatInfringerReviewAccounts } from './repeat-infringer-locks.mts'
import { lockCopyrightPlacementTransitions } from './action-delivery-placement-locking.mts'
import { renewCopyrightActionIntentLease } from './action-delivery-claims.mts'
import { lockCopyrightCaseForWrite } from './case-write-lock.mts'
import type { CopyrightClaimedActionIntent } from './action-delivery-state.mts'
import { readCopyrightActionPreparation } from './action-delivery-preparation-facts.mts'

export async function lockActionForPreparation(
  intent: CopyrightClaimedActionIntent,
  initial: LockedCopyrightActionDelivery,
  transaction: OwnedTransaction,
) {
  if (initial.action === 'withhold' && !initial.media_upload_id) return initial
  if (initial.action === 'restore' && initial.copyright_notice_deadline_id)
    await lockCopyrightRepeatInfringerReviewAccounts(initial.copyright_notice_id, transaction)
  // Restriction writers take the case before the placement. Recheck the lease and
  // restriction after waiting so a concurrent lift cannot be overwritten.
  await lockCopyrightCaseForWrite(initial.copyright_notice_id, transaction)
  const legal = await readCopyrightActionPreparation(intent.id, intent.lease_token, transaction)
  if (!legal || legal.action === 'withhold') return legal
  if (!(await renewCopyrightActionIntentLease(intent.id, intent.lease_token, transaction)))
    return null
  await lockCopyrightPlacementTransitions([legal.placement_id], transaction)
  return readCopyrightActionPreparation(intent.id, intent.lease_token, transaction)
}

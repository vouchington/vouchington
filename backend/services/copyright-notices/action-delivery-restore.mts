import { rollbackCopyrightRestorePreparation } from './action-delivery-preparation-admission.mts'
import type { LockedCopyrightActionDelivery } from './action-delivery-locking-types.mts'
import type { OwnedTransaction, TransactionQuery } from '@data-stores/psql'
import { runSequentially } from '@modules/utils/run-sequentially'
import sql from 'sql-template-strings'
import { clearUnavailableImagePlacementCopyrightWithholding } from '@services/images/placement-copyright-resolution'
import { createCopyrightPosterNoticesInTransaction } from './restriction-poster-notices.mts'
import type { CopyrightRestorationOutcome } from './statement-of-reasons.mts'
import { resolveCopyrightDeadlineIfComplete } from './action-delivery-finalization.mts'
import {
  completeCopyrightActionIntentInTransaction,
  insertCopyrightActionLifecycleEvent,
  hasOtherActiveCopyrightRestrictions,
  liftCopyrightRestrictionInTransaction,
} from './action-delivery-state.mts'
import { syncCopyrightIncidentsAfterStatutoryRestoreInTransaction } from './statutory-restoration-incidents.mts'

export async function completeUnavailableRestore(input: {
  intentId: string
  legal: LockedCopyrightActionDelivery
  now: Date
  query: OwnedTransaction
}): Promise<void> {
  await runSequentially([
    () =>
      liftCopyrightRestrictionAndResolveDeadline({ ...input, restorationOutcome: 'unavailable' }),
    () => clearUnavailableWithholding(input.legal, { query: input.query }),
    () =>
      completeCopyrightActionIntentInTransaction({
        intentId: input.intentId,
        leaseToken: input.legal.lease_token,
        outcome: 'completed',
        completedAt: input.now,
        failureMessage:
          'Restoration resolved without delivery because the placement is unavailable.',
        query: input.query,
      }),
    () => syncCopyrightIncidentsAfterStatutoryRestoreInTransaction(input.legal, input.query),
  ])
}

/** The other-ground predicate and every resulting effect share the caller’s generation-ordered transaction. */
export async function retainRestoreWhenOtherRestrictionsActive(input: {
  intentId: string
  legal: LockedCopyrightActionDelivery
  now: Date
  query: OwnedTransaction
}): Promise<boolean> {
  await liftCopyrightRestrictionInTransaction(
    input.legal.copyright_restriction_id,
    input.now,
    input.query,
  )
  if (!(await hasOtherActiveCopyrightRestrictions(input.legal, input.query))) return false
  await rollbackCopyrightRestorePreparation(input.query)
  await runSequentially([
    () =>
      insertCopyrightActionLifecycleEvent(
        input.legal,
        input.intentId,
        'restriction_lifted_placement_retained',
        input.query,
      ),
    () =>
      liftCopyrightRestrictionAndResolveDeadline({
        ...input,
        restorationOutcome: 'still_hidden',
      }),
    () =>
      completeCopyrightActionIntentInTransaction({
        intentId: input.intentId,
        leaseToken: input.legal.lease_token,
        outcome: 'completed',
        completedAt: input.now,
        query: input.query,
      }),
    () => syncCopyrightIncidentsAfterStatutoryRestoreInTransaction(input.legal, input.query),
  ])
  return true
}

export async function authorizeRestoreBeforeDelivery(input: {
  legal: LockedCopyrightActionDelivery
  intentId: string
  now: Date
  query: OwnedTransaction
}): Promise<void> {
  await liftCopyrightRestrictionAndResolveDeadline({ ...input, restorationOutcome: 'visible' })
}

async function liftCopyrightRestrictionAndResolveDeadline(input: {
  restorationOutcome: CopyrightRestorationOutcome
  legal: LockedCopyrightActionDelivery
  now: Date
  query: OwnedTransaction
}): Promise<void> {
  await runSequentially([
    () =>
      liftCopyrightRestrictionInTransaction(
        input.legal.copyright_restriction_id,
        input.now,
        input.query,
      ),
    async () => {
      const targetId = await getCopyrightRestrictionTargetId(
        input.legal.copyright_restriction_id,
        input.query,
      )
      await createCopyrightPosterNoticesInTransaction(
        {
          noticeId: input.legal.copyright_notice_id,
          targetId,
          restrictionId: input.legal.copyright_restriction_id,
          event: 'restriction_ended',
          restorationOutcome: input.restorationOutcome,
          restorationCause: input.legal.reversal_by_administrator_lift
            ? 'administrator_lift'
            : input.legal.reversal_by_complaint
              ? 'complaint_reversed'
              : input.legal.reversal_by_appeal
                ? 'appeal_reversed'
                : input.legal.reversal_by_review
                  ? 'review_reversed'
                  : input.legal.hold_resolution_authorized || input.legal.filing_release_authorized
                    ? 'hold_resolved'
                    : 'counter_notice_window',
        },
        input.query,
      )
    },
    () =>
      resolveCopyrightDeadlineIfComplete(
        input.legal.copyright_notice_deadline_id,
        input.now,
        input.query,
      ),
  ])
}

async function clearUnavailableWithholding(
  legal: LockedCopyrightActionDelivery,
  options: { query: OwnedTransaction },
): Promise<void> {
  if (await hasOtherActiveCopyrightRestrictions(legal, options.query)) return
  await clearUnavailableImagePlacementCopyrightWithholding(legal.placement_id, options)
}

async function getCopyrightRestrictionTargetId(
  restrictionId: string,
  query: TransactionQuery,
): Promise<string> {
  const { rows } = await query<{
    copyright_notice_target_id: string
  }>(sql`/* liftCopyrightRestrictionAndResolveDeadline:target */
    SELECT copyright_notice_target_id FROM copyright_restrictions WHERE id = ${restrictionId}
  `)
  return rows[0]!.copyright_notice_target_id
}

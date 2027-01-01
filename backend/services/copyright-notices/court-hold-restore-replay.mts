import type { LockedCopyrightActionDelivery } from './action-delivery-locking-types.mts'
import type { TransactionQuery } from '@data-stores/psql/types'
import { getImagePlacementForCopyright } from '@services/images/placements'
import sql from 'sql-template-strings'
import { getCopyrightSweepLimits } from './work-limits.mts'
import {
  copyrightActionDeliveryFacts,
  readCopyrightActionDeadline,
  type CopyrightActionFacts,
} from './action-delivery-facts.mts'
import { hasCopyrightActionBlocker } from './action-delivery-locking.mts'
import { isCurrentPlacementForIntent } from './action-delivery-mutation.mts'
import { reopenCopyrightRestoreIntentInTransaction } from './action-delivery-state.mts'

/**
 * One page of at most `getCopyrightSweepLimits().batchSize` (hard max 100) blocked restore intents.
 * Intents past the page stay blocked for the reconcile sweep, which keyset-pages every blocked
 * restore intent and continues itself. The caller owns the complete case placement fence and notice
 * lock through commit.
 */
export async function selectBlockedCopyrightRestoreIntentIds(
  noticeId: string,
  query: TransactionQuery,
): Promise<string[]> {
  const { rows } = await query<{ id: string }>(sql`/* selectBlockedCopyrightRestoreIntentIds */
    SELECT intent.id FROM copyright_notice_action_work_items intent
    WHERE intent.copyright_notice_id = ${noticeId}
      AND intent.action = 'restore' AND intent.state = 'blocked'
    ORDER BY intent.id
    LIMIT ${getCopyrightSweepLimits().batchSize}
  `)
  return rows.map(row => row.id)
}

/** Rechecks blocked state and original authority; provider failures require explicit operator replay. */
export async function replayEligibleCopyrightRestoreIntentsInTransaction(input: {
  noticeId: string
  intentIds: string[]
  now: Date
  query: TransactionQuery
}): Promise<string[]> {
  const reopened: string[] = []
  for (const intentId of input.intentIds) {
    // oxlint-disable-next-line no-await-in-loop -- each original authority is proved before its conditional reset.
    if (await replayOriginalRestore(intentId, input)) reopened.push(intentId)
  }
  return reopened
}

/** The recovery owner supplies SERIALIZABLE isolation for its complete authority snapshot. */
export async function recoverEligibleCopyrightRestoreIntentInTransaction({
  query,
  ...input
}: {
  noticeId: string
  intentId: string
  now: Date
  query: TransactionQuery
}): Promise<boolean> {
  const statement = sql`/* recoverEligibleCopyrightRestoreIntentInTransaction:facts */
    SELECT facts.lease_token, facts.copyright_notice_id, facts.copyright_restriction_id,
      facts.placement_id, facts.image_id, facts.media_upload_id, facts.expected_placement_revision, facts.action,
      facts.copyright_notice_deadline_id, facts.copyright_notice_submission_id,
      facts.filing_release_authorized, facts.restriction_lifted_at, facts.human_reviewed_at,
      facts.human_review_action, facts.reversal_authorized, facts.reversal_by_review,
      facts.reversal_by_appeal, facts.reversal_by_administrator_lift, facts.reversal_by_complaint,
      facts.hold_resolution_authorized,
      deadline.earliest_restoration_at, deadline.resolved_at, deadline.cancelled_at
    FROM (`.append(blockedCopyrightRestoreFacts(input.intentId, input.noticeId)).append(sql`) facts
    LEFT JOIN copyright_notice_deadlines deadline ON deadline.id = facts.copyright_notice_deadline_id
    WHERE facts.copyright_notice_deadline_id IS NULL OR deadline.id IS NOT NULL`)
  const { rows } = await query<LockedCopyrightActionDelivery>(statement)
  return replayOriginalRestoreWithFacts(input.intentId, rows[0] ?? null, { ...input, query })
}

function blockedCopyrightRestoreFacts(intentId: string, noticeId: string) {
  return copyrightActionDeliveryFacts().append(sql`
    WHERE intent.id = ${intentId} AND target.copyright_notice_id = ${noticeId}
      AND intent.action = 'restore' AND intent.state = 'blocked'`)
}

async function replayOriginalRestore(
  intentId: string,
  input: { noticeId: string; now: Date; query: TransactionQuery },
): Promise<boolean> {
  const statement = blockedCopyrightRestoreFacts(intentId, input.noticeId).append(sql`
    /* replayEligibleCopyrightRestoreIntentsInTransaction:read */`)
  const { rows } = await input.query<CopyrightActionFacts>(statement)
  const facts = rows[0]
  if (!facts) return false
  const legal = await readCopyrightActionDeadline(facts, input.query)
  return replayOriginalRestoreWithFacts(intentId, legal, input)
}

async function replayOriginalRestoreWithFacts(
  intentId: string,
  legal: LockedCopyrightActionDelivery | null,
  { query, ...input }: { now: Date; query: TransactionQuery },
): Promise<boolean> {
  if (!legal || (await hasCopyrightActionBlocker(legal, input.now, query))) return false
  if (!(await originalRestorationAuthorityIsValid(legal, input.now, query))) return false
  if (legal.media_upload_id) {
    const { rowCount } = await query(sql`/* privateUploadRestoreReplay */
      SELECT 1 FROM media_placements WHERE id = ${legal.media_upload_id}
        AND (revision = ${legal.expected_placement_revision} OR retired_at IS NOT NULL)`)
    return rowCount === 1 && reopenCopyrightRestoreIntentInTransaction(intentId, query)
  }
  const current = await getImagePlacementForCopyright(legal.placement_id, { query })
  const retainedUnavailable =
    legal.copyright_notice_submission_id &&
    current?.deleted &&
    current.imageId === legal.image_id &&
    (current.revision === legal.expected_placement_revision ||
      current.revision === legal.expected_placement_revision + 1)
  if (!isCurrentPlacementForIntent(current, legal) && !retainedUnavailable) return false
  const { rows: images } = await query<{ ready: boolean }>(sql`
    /* replayEligibleCopyrightRestoreIntentsInTransaction:readiness */
    SELECT upload_completed_at IS NOT NULL AND deleted_at IS NULL
      AND quarantine_pending_at IS NULL AND is_flagged_by_openai_omni_moderation = FALSE
      AND openai_omni_moderation_results IS NOT NULL
      AND openai_omni_moderation_created_at IS NOT NULL AS ready
    FROM images WHERE id = ${legal.image_id}
  `)
  if (!images[0]?.ready) return false
  return reopenCopyrightRestoreIntentInTransaction(intentId, query)
}

async function originalRestorationAuthorityIsValid(
  legal: LockedCopyrightActionDelivery,
  now: Date,
  query: TransactionQuery,
): Promise<boolean> {
  if (
    legal.human_review_action === 'reverse' ||
    legal.reversal_authorized ||
    legal.hold_resolution_authorized ||
    legal.filing_release_authorized
  )
    return true
  if (
    !legal.copyright_notice_deadline_id ||
    !legal.human_reviewed_at ||
    !legal.earliest_restoration_at ||
    legal.earliest_restoration_at > now ||
    legal.cancelled_at !== null ||
    (legal.resolved_at !== null && legal.restriction_lifted_at === null)
  )
    return false
  const { rows } = await query<{ valid: boolean }>(sql`
    /* replayEligibleCopyrightRestoreIntentsInTransaction:originalCounterNotice */
    SELECT EXISTS (
      SELECT 1 FROM copyright_notice_deadlines deadline
      JOIN copyright_notice_submission_assessments assessment
        ON assessment.id = deadline.qualifying_counter_notice_assessment_id
      JOIN copyright_notice_submissions submission ON submission.id = assessment.copyright_notice_submission_id
      JOIN copyright_notice_counter_notice_assessment_targets scope
        ON scope.copyright_notice_submission_assessment_id = assessment.id
      JOIN copyright_restrictions restriction ON restriction.copyright_notice_target_id = scope.copyright_notice_target_id
      WHERE deadline.id = ${legal.copyright_notice_deadline_id}
        AND deadline.copyright_notice_id = ${legal.copyright_notice_id}
        AND restriction.id = ${legal.copyright_restriction_id}
        AND submission.kind = 'counter_notice'
        AND submission.current_assessment_identity_id = assessment.id
        AND submission.current_assessment_is_substantially_compliant
    ) AS valid
  `)
  return rows[0]?.valid ?? false
}

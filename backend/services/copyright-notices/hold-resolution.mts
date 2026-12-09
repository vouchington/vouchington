import { insertCopyrightCourtFilingRestoreIntents } from './court-filing-restrictions.mts'
import { beginTransaction } from '@data-stores/psql'
import {
  advanceCopyrightLastLegalActivityAt,
  lockCopyrightNoticeForLegalWrite,
} from './last-legal-activity.mts'
import type { TransactionQuery } from '@data-stores/psql/types'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import type { PrivateUser } from '@services/users/types'
import type { CopyrightHoldResolutionKind, CopyrightLegalHoldResolutionRecord } from './types.mts'
import { currentUserCanReviewCopyrightNotices } from './authorization.mts'
import { encryptSecret } from '@modules/token-secrets'
import { enqueueBulkApplyCopyrightActions } from '@queues/notifications/enqueues'
import {
  replayEligibleCopyrightRestoreIntentsInTransaction,
  selectBlockedCopyrightRestoreIntentIds,
} from './court-hold-restore-replay.mts'
import { collectKeysetPages } from './bounded-reads.mts'
import { getCopyrightSweepLimits } from './work-limits.mts'

type ResolveCopyrightLegalHoldInput = {
  currentUser: PrivateUser
  assessmentId: string
  resolvedAt: Date
  resolutionKind: CopyrightHoldResolutionKind
  rationale: string
}

export async function resolveCopyrightLegalHold(
  input: ResolveCopyrightLegalHoldInput,
): Promise<CopyrightLegalHoldResolutionRecord> {
  await using transaction = await beginTransaction()
  const result = await resolveCopyrightLegalHoldInTransaction(input, transaction)
  await transaction.commit()
  void enqueueBulkApplyCopyrightActions(result.intentIds)
  return result.resolution
}

/** The owner's legal record, exact replay and audit commit together; no external effects here. */
async function resolveCopyrightLegalHoldInTransaction(
  input: ResolveCopyrightLegalHoldInput,
  transaction: TransactionQuery,
): Promise<{ resolution: CopyrightLegalHoldResolutionRecord; intentIds: string[] }> {
  assert(currentUserCanReviewCopyrightNotices(input.currentUser), 403, 'Forbidden')
  const { rows: identities } = await transaction<{ copyright_notice_id: string }>(sql`
    /* resolveCopyrightLegalHold:identity */
    SELECT submission.copyright_notice_id FROM copyright_notice_legal_hold_assessments assessment
    JOIN copyright_notice_submissions submission ON submission.id = assessment.copyright_notice_submission_id
    WHERE assessment.id = ${input.assessmentId}
  `)
  assert(identities[0], 404, 'Copyright legal hold assessment not found')
  const lockedNotice = await lockCopyrightNoticeForLegalWrite(
    transaction,
    identities[0].copyright_notice_id,
  )
  assert(lockedNotice, 404, 'Copyright legal hold assessment not found')
  const assessment = { copyright_notice_id: lockedNotice.noticeId }
  const { rows } = await transaction(sql`/* resolveCopyrightLegalHold */
    INSERT INTO copyright_notice_legal_hold_resolutions (
      copyright_notice_legal_hold_assessment_id, resolved_at, resolved_by_id, resolution_kind,
      rationale_ciphertext
    ) VALUES (
      ${input.assessmentId}, ${input.resolvedAt}, ${input.currentUser.id}, ${input.resolutionKind},
      ${encryptSecret(input.rationale, `copyright-legal-hold-resolution:${input.assessmentId}`)}
    )
    ON CONFLICT (copyright_notice_legal_hold_assessment_id) DO NOTHING
    RETURNING id, copyright_notice_legal_hold_assessment_id, resolved_at, resolved_by_id,
      resolution_kind, rationale_ciphertext
  `)
  const resolution = rows[0] as CopyrightLegalHoldResolutionRecord | undefined
  assert(resolution, 409, 'Copyright legal hold is already resolved')
  await transaction(sql`/* resolveCopyrightLegalHold:event */
    INSERT INTO copyright_notice_lifecycle_changes (copyright_notice_id, change_type, changed_by_id,
      copyright_notice_legal_hold_resolution_id)
    VALUES (${assessment.copyright_notice_id}, 'legal_hold_resolved', ${input.currentUser.id}, ${resolution.id})
  `)
  await transaction(sql`
    /* resolveCopyrightLegalHold:insertRestoreIntents */
    INSERT INTO copyright_notice_action_work_items (
      copyright_restriction_id, copyright_notice_deadline_id, expected_placement_revision, action
    ) SELECT restriction.id, NULL, placement.revision, 'restore'
    FROM copyright_legal_hold_restrictions source
    JOIN copyright_restrictions restriction ON restriction.id = source.copyright_restriction_id
    JOIN copyright_notice_targets target ON target.id = restriction.copyright_notice_target_id
    JOIN media_placements placement ON placement.id = target.placement_id
    WHERE source.copyright_notice_legal_hold_assessment_id = ${input.assessmentId}
      AND restriction.lifted_at IS NULL
    ORDER BY restriction.id, placement.revision
    ON CONFLICT (copyright_restriction_id, expected_placement_revision, action) DO NOTHING
  `)
  // A fresh statement sees a competing insertion after the unique conflict has resolved.
  // no-mistakes-disable-next-line query-reached-per-item: collectKeysetPages reads one entity's rows in keyset pages of the configured copyright batch size; each page needs the previous page's last row
  const restrictionRows = await collectKeysetPages<{ restriction_id: string; intent_id: string }>(
    getCopyrightSweepLimits().batchSize,
    async (after, limit) => {
      const { rows: page } = await transaction<{ restriction_id: string; intent_id: string }>(sql`
    /* resolveCopyrightLegalHold:affectedRestrictions */
    SELECT source.copyright_restriction_id AS restriction_id, intent.id AS intent_id
    FROM copyright_legal_hold_restrictions source
    JOIN copyright_restrictions restriction ON restriction.id = source.copyright_restriction_id
    JOIN copyright_notice_targets target ON target.id = restriction.copyright_notice_target_id
    JOIN media_placements placement ON placement.id = target.placement_id
    JOIN copyright_notice_action_work_items intent
      ON intent.copyright_restriction_id = restriction.id
      AND intent.expected_placement_revision = placement.revision AND intent.action = 'restore'
    WHERE source.copyright_notice_legal_hold_assessment_id = ${input.assessmentId}
      AND restriction.lifted_at IS NULL
      AND (${after?.restriction_id ?? null}::uuid IS NULL
        OR source.copyright_restriction_id > ${after?.restriction_id ?? null}::uuid)
    ORDER BY source.copyright_restriction_id
    LIMIT ${limit}
  `)
      return page
    },
  )
  const filingRestoreIds = await insertCopyrightCourtFilingRestoreIntents(
    assessment.copyright_notice_id,
    transaction,
  )
  const replayedIds = await replayEligibleCopyrightRestoreIntentsInTransaction({
    noticeId: assessment.copyright_notice_id,
    intentIds: await selectBlockedCopyrightRestoreIntentIds(
      assessment.copyright_notice_id,
      transaction,
    ),
    now: input.resolvedAt,
    query: transaction,
  })
  const result = {
    resolution,
    intentIds: [
      ...new Set([
        ...restrictionRows.map(row => row.intent_id),
        ...filingRestoreIds,
        ...replayedIds,
      ]),
    ],
  }
  await advanceCopyrightLastLegalActivityAt(transaction, lockedNotice)
  return result
}

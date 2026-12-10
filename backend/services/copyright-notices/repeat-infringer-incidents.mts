import { beginTransaction, type OwnedTransaction } from '@data-stores/psql'
import {
  advanceCopyrightLastLegalActivityAt,
  lockCopyrightNoticeForLegalWrite,
} from './last-legal-activity.mts'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { encryptSecret } from '@modules/token-secrets'
import type { PrivateUser } from '@services/users/types'
import { currentUserCanReviewCopyrightNotices } from './authorization.mts'
import {
  lockCopyrightRepeatInfringerReviewAccounts,
  recheckCopyrightRepeatInfringerReviewAccounts,
} from './repeat-infringer-locks.mts'
import { hasTwoOperativeRepeatInfringerIncidentsSql } from './repeat-infringer-threshold-sql.mts'
import {
  anyReversalSourceSql,
  statutoryRestorationSourceSql,
} from './restriction-reversal-sources-sql.mts'
import { copyrightPlacementPartiesSql } from '@data-stores/psql/copyright-placement-parties'
import { recordCopyrightRepeatInfringerTargetProvenance } from './repeat-infringer-target-provenance.mts'
import { retainCopyrightCaseIncidentParties } from './retention-parties-admission.mts'

export type CopyrightRepeatInfringerDisposition = 'withdrawn' | 'duplicate' | 'abusive'

export async function syncCopyrightRepeatInfringerIncidents(
  noticeId: string,
  transaction: OwnedTransaction,
): Promise<void> {
  const accountIds = await recheckCopyrightRepeatInfringerReviewAccounts(noticeId, transaction)
  const statement = sql`
    /* syncCopyrightRepeatInfringerIncidents */
    WITH eligible_targets AS (
      SELECT target.*,
        NOT (`
  statement.append(anyReversalSourceSql())
  statement.append(sql`) AND NOT (`)
  statement.append(statutoryRestorationSourceSql())
  statement.append(sql`) AS is_operative_restriction
      FROM copyright_notice_targets target
      JOIN copyright_restrictions restriction
        ON restriction.copyright_notice_target_id = target.id
      WHERE target.copyright_notice_id = ${noticeId}
        AND (
          restriction.human_review_action = 'confirm'
          OR EXISTS (
            SELECT 1 FROM copyright_notice_appeal_reviews review
            WHERE review.copyright_restriction_id = restriction.id AND review.action = 'confirm'
          )
        )
    ), current_target_owners AS (
      SELECT DISTINCT target.id AS copyright_notice_target_id,
        party.user_id AS account_user_id
      FROM eligible_targets target
      CROSS JOIN LATERAL `)
  statement.append(copyrightPlacementPartiesSql('strike'))
  statement.append(sql` party
    ), owners AS (
      SELECT DISTINCT owner.account_user_id
      FROM current_target_owners owner
      JOIN eligible_targets target ON target.id = owner.copyright_notice_target_id
      WHERE target.is_operative_restriction
      UNION
      SELECT incident.account_user_id
      FROM copyright_repeat_infringer_incident_targets provenance
      JOIN copyright_repeat_infringer_incidents incident
        ON incident.id = provenance.copyright_repeat_infringer_incident_id
        AND incident.copyright_notice_id = provenance.copyright_notice_id
      JOIN eligible_targets target
        ON target.id = provenance.copyright_notice_target_id
        AND target.is_operative_restriction
      WHERE provenance.copyright_notice_id = ${noticeId}
    ), desired AS (
      SELECT owners.account_user_id,
        NOT EXISTS (
          SELECT 1 FROM copyright_repeat_infringer_incidents incident
          WHERE incident.copyright_notice_id = ${noticeId}
            AND incident.account_user_id = owners.account_user_id
            AND incident.current_disposition IS NOT NULL
        ) AS is_operative
      FROM owners
    ), upserted AS (
      INSERT INTO copyright_repeat_infringer_incidents (
        account_user_id, copyright_notice_id, is_operative
      )
      SELECT account_user_id, ${noticeId}, is_operative FROM desired
      ON CONFLICT (account_user_id, copyright_notice_id) DO UPDATE
      SET is_operative = EXCLUDED.is_operative
      WHERE copyright_repeat_infringer_incidents.is_operative IS DISTINCT FROM EXCLUDED.is_operative
      RETURNING account_user_id, is_operative
    ), cleared AS (
      UPDATE copyright_repeat_infringer_incidents incident
      SET is_operative = false
      WHERE incident.copyright_notice_id = ${noticeId}
        AND incident.is_operative
        AND NOT EXISTS (
          SELECT 1 FROM desired WHERE desired.account_user_id = incident.account_user_id
        )
      RETURNING incident.account_user_id
    )
    SELECT account_user_id, is_operative FROM upserted
    UNION ALL
    SELECT account_user_id, false FROM cleared
  `)
  const { rows: changedIncidents } = await transaction<{ account_user_id: string }>(statement)
  await retainCopyrightCaseIncidentParties(
    transaction,
    noticeId,
    changedIncidents.map(row => row.account_user_id),
  )
  await recordCopyrightRepeatInfringerTargetProvenance(noticeId, transaction)
  if (accountIds.length === 0) return
  const openReview = sql`
    /* syncCopyrightRepeatInfringerIncidents:openReview */
    WITH eligible AS (
      SELECT candidate.id AS account_user_id, uuidv7() AS review_identity_id
      FROM UNNEST(${accountIds}::uuid[]) AS candidate(id)
      JOIN users live_account ON live_account.id = candidate.id AND live_account.deleted_at IS NULL
      LEFT JOIN copyright_repeat_infringer_account_states account_state
        ON account_state.account_user_id = candidate.id
      WHERE account_state.current_open_review_identity_id IS NULL AND `
  openReview.append(hasTwoOperativeRepeatInfringerIncidentsSql(sql`candidate.id`)).append(sql`
      ORDER BY candidate.id
    ), opened AS (
      INSERT INTO copyright_repeat_infringer_account_states (account_user_id, current_open_review_identity_id)
      SELECT account_user_id, review_identity_id FROM eligible ORDER BY account_user_id
      ON CONFLICT (account_user_id) DO UPDATE
      SET current_open_review_identity_id = EXCLUDED.current_open_review_identity_id
      WHERE copyright_repeat_infringer_account_states.current_open_review_identity_id IS NULL
      RETURNING account_user_id, current_open_review_identity_id
    ), identities AS (
      INSERT INTO copyright_repeat_infringer_review_identities (id, account_user_id)
      SELECT current_open_review_identity_id, account_user_id FROM opened ORDER BY account_user_id
      RETURNING id
    ) SELECT count(*) FROM identities
  `)
  await transaction(openReview)
}

export async function recordCopyrightRepeatInfringerDisposition(input: {
  currentUser: PrivateUser
  incidentId: string
  disposition: CopyrightRepeatInfringerDisposition
  rationale: string
  recordedAt: Date
}): Promise<void> {
  assert(currentUserCanReviewCopyrightNotices(input.currentUser), 403, 'Forbidden')
  assert(input.rationale.trim() && input.rationale.length <= 10_000, 422, 'rationale is required')
  await using transaction = await beginTransaction()
  const { rows: identities } = await transaction<{ copyright_notice_id: string }>(sql`
    /* recordCopyrightRepeatInfringerDisposition:identity */
    SELECT copyright_notice_id FROM copyright_repeat_infringer_incidents
    WHERE id = ${input.incidentId}
  `)
  const noticeId = identities[0]?.copyright_notice_id
  assert(noticeId, 404, 'Copyright repeat-infringer incident not found')
  await lockCopyrightRepeatInfringerReviewAccounts(noticeId, transaction)
  const lockedNotice = await lockCopyrightNoticeForLegalWrite(transaction, noticeId)
  assert(lockedNotice, 404, 'Copyright repeat-infringer incident not found')
  const { rows } = await transaction<{
    current_disposition: CopyrightRepeatInfringerDisposition | null
  }>(sql`
    /* recordCopyrightRepeatInfringerDisposition */
    SELECT current_disposition FROM copyright_repeat_infringer_incidents
    WHERE id = ${input.incidentId}
  `)
  const incident = rows[0]
  assert(incident, 404, 'Copyright repeat-infringer incident not found')
  assert(
    !incident.current_disposition,
    409,
    'Copyright repeat-infringer incident already has a disposition',
  )
  const { rowCount } = await transaction(sql`
    /* recordCopyrightRepeatInfringerDisposition:current */
    UPDATE copyright_repeat_infringer_incidents
    SET is_operative = false,
      current_disposition = ${input.disposition},
      current_disposition_recorded_at = ${input.recordedAt},
      current_disposition_recorded_by_id = ${input.currentUser.id}
    WHERE id = ${input.incidentId} AND current_disposition IS NULL
  `)
  assert(rowCount === 1, 409, 'Copyright repeat-infringer incident already has a disposition')
  const { rows: inserted } = await transaction<{ id: string }>(sql`
    /* recordCopyrightRepeatInfringerDisposition:insert */
    INSERT INTO copyright_repeat_infringer_dispositions (
      copyright_repeat_infringer_incident_id, disposition, rationale_ciphertext, recorded_at,
      recorded_by_id
    ) VALUES (
      ${input.incidentId}, ${input.disposition},
      ${encryptSecret(input.rationale, `copyright-repeat-infringer-disposition:${input.incidentId}`)},
      ${input.recordedAt}, ${input.currentUser.id}
    )
    RETURNING id
  `)
  assert(inserted[0], 409, 'Copyright repeat-infringer incident already has a disposition')
  await syncCopyrightRepeatInfringerIncidents(noticeId, transaction)
  await advanceCopyrightLastLegalActivityAt(transaction, lockedNotice)
  await transaction.commit()
}

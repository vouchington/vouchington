import { write } from '@data-stores/psql'
import { copyrightPlacementPartiesSql } from '@data-stores/psql/copyright-placement-parties'
import type { FiniteValue } from '@data-stores/psql/finite-values/index'
import type { PrivateUser } from '@services/users/types'
import sql from 'sql-template-strings'
import { currentUserCanReviewCopyrightNotices } from './authorization.mts'
import type { CopyrightPublicNotice } from './read-models-notice-types.mts'
import type { EuParticipantNoticeHead } from './read-models-territorial.mts'

export type CopyrightParticipantNoticeHead = EuParticipantNoticeHead & {
  jurisdiction: Exclude<FiniteValue<'copyright_jurisdictions'>, 'other'>
  received_at: Date
  accepted_at: Date | null
  provisional_withholding_at: Date | null
  target_count: number
  claimant: CopyrightPublicNotice['claimant']
}

export async function selectCopyrightParticipantNoticeHead(
  noticeId: string,
  currentUser: PrivateUser,
): Promise<CopyrightParticipantNoticeHead | null> {
  const canReview = currentUserCanReviewCopyrightNotices(currentUser)
  const headSql = sql`/* getCopyrightParticipantNoticeDetail:notice */
    WITH base AS (
      SELECT
        notice.id,
        notice.jurisdiction,
        notice.received_at,
        notice.accepted_at,
        notice.provisional_withholding_at,
        notice.claimant_user_id,
        notice.current_territorial_decision_identity_id,
        notice.territorial_decision_outcome,
        notice.territorial_decided_at,
        poster.user_id IS NOT NULL AS is_poster
      FROM copyright_notices notice
      LEFT JOIN LATERAL (
        SELECT party.user_id
        FROM copyright_notice_targets target
        CROSS JOIN LATERAL `
  headSql.append(copyrightPlacementPartiesSql('respond'))
  headSql.append(sql` party
        WHERE target.copyright_notice_id = notice.id
          AND party.user_id = ${currentUser.id}
          AND (
            (NOT ${canReview} AND notice.claimant_user_id IS DISTINCT FROM ${currentUser.id})
            OR (
              notice.jurisdiction = 'eu_dsa'
              AND notice.current_territorial_decision_identity_id IS NOT NULL
            )
          )
        LIMIT 1
      ) poster ON TRUE
      WHERE notice.id = ${noticeId}
    ),
    viewer AS (
      SELECT
        base.id,
        base.jurisdiction,
        base.received_at,
        base.accepted_at,
        base.provisional_withholding_at,
        base.claimant_user_id,
        base.current_territorial_decision_identity_id,
        base.territorial_decision_outcome,
        base.territorial_decided_at,
        base.is_poster,
        CASE
          WHEN ${canReview} THEN 'staff'
          WHEN base.claimant_user_id = ${currentUser.id} THEN 'claimant'
          WHEN base.is_poster THEN 'poster'
          ELSE NULL
        END AS viewer_role
      FROM base
    )
    SELECT
      viewer.id,
      viewer.jurisdiction,
      viewer.received_at,
      viewer.accepted_at,
      viewer.provisional_withholding_at,
      viewer.claimant_user_id,
      viewer.viewer_role,
      viewer.is_poster,
      CASE
        WHEN viewer.accepted_at IS NOT NULL THEN (
          SELECT count(*)::integer
          FROM copyright_notice_targets target
          WHERE target.copyright_notice_id = viewer.id
        )
        ELSE 0
      END AS target_count,
      CASE
        WHEN viewer.accepted_at IS NOT NULL AND viewer.claimant_user_id IS NOT NULL THEN (
          SELECT jsonb_build_object(
            'user_id', embedded.id,
            'display_name', COALESCE(embedded.display_account->>'name', embedded.username, 'Vouchington member')
          )
          FROM view_embedded_users embedded
          WHERE embedded.id = viewer.claimant_user_id
        )
        ELSE NULL
      END AS claimant,
      CASE
        WHEN viewer.jurisdiction = 'eu_dsa' THEN viewer.current_territorial_decision_identity_id
        ELSE NULL
      END AS decision_id,
      CASE
        WHEN viewer.jurisdiction = 'eu_dsa' THEN viewer.territorial_decision_outcome
        ELSE NULL
      END AS decision_outcome,
      CASE
        WHEN viewer.jurisdiction = 'eu_dsa' THEN viewer.territorial_decided_at
        ELSE NULL
      END AS decision_decided_at,
      CASE
        WHEN viewer.jurisdiction = 'eu_dsa'
          AND viewer.current_territorial_decision_identity_id IS NOT NULL
          AND viewer.territorial_decision_outcome = 'no_action'
          THEN (
            SELECT MIN(request.decided_at)
            FROM copyright_territorial_redress_requests request
            WHERE request.copyright_territorial_decision_id = viewer.current_territorial_decision_identity_id
              AND request.staff_disposition = 'revoke'
          )
        ELSE NULL
      END AS decision_reopened_at,
      own_request.id AS own_request_id,
      own_request.idempotency_key AS own_request_idempotency_key,
      own_request.filed_by AS own_request_filed_by,
      own_request.received_at AS own_request_received_at,
      own_request.explanation_ciphertext AS own_request_explanation_ciphertext,
      own_request.staff_disposition AS own_request_staff_disposition,
      own_request.rationale_ciphertext AS own_request_rationale_ciphertext,
      own_request.decided_at AS own_request_decided_at
    FROM viewer
    LEFT JOIN copyright_territorial_redress_requests own_request
      ON viewer.jurisdiction = 'eu_dsa'
      AND viewer.current_territorial_decision_identity_id IS NOT NULL
      AND own_request.copyright_territorial_decision_id = viewer.current_territorial_decision_identity_id
      AND own_request.submitted_by_id = ${currentUser.id}
    WHERE viewer.viewer_role IS NOT NULL
  `)
  // Read the primary so a notice, participant role, or decision change is visible immediately before access checks.
  const { rows } = await write<CopyrightParticipantNoticeHead>(headSql)
  return rows[0] ?? null
}

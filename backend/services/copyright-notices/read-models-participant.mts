import { beginTransaction, type QueryExecutor } from '@data-stores/psql'
import { copyrightPlacementPartiesSql } from '@data-stores/psql/copyright-placement-parties'
import sql from 'sql-template-strings'
import type { PrivateUser } from '@services/users/types'
import { currentUserCanReviewCopyrightNotices } from './authorization.mts'
import {
  selectParticipantNoticeSubmissions,
  selectParticipantRespondableTargetIds,
} from './bounded-reads.mts'
import { selectCopyrightParticipantNoticeHead } from './participant-notice-head.mts'
import { selectCopyrightParticipantStatements } from './participant-statements.mts'
import {
  selectCopyrightPublicNoticeTargets,
  selectCopyrightPublicNoticeTimeline,
} from './read-models.mts'
import type { CopyrightParticipantNoticeDetail } from './read-models-notice-types.mts'
import { buildEuParticipantCase, readEuParticipantCaseData } from './read-models-territorial.mts'

export async function getCopyrightParticipantNoticeDetail(
  noticeId: string,
  currentUser: PrivateUser,
): Promise<CopyrightParticipantNoticeDetail | null> {
  // Read the primary so a notice, participant role, or decision change is visible immediately before access checks.
  const head = await selectCopyrightParticipantNoticeHead(noticeId, currentUser)
  if (!head) return null
  const hasPublicDetail = head.accepted_at !== null && head.target_count > 0
  if (head.jurisdiction !== 'eu_dsa' && !hasPublicDetail) return null
  const timelineAudience = head.viewer_role === 'staff' ? 'staff' : 'member'
  await using transaction = await beginTransaction()
  const targets = hasPublicDetail
    ? await selectCopyrightPublicNoticeTargets(noticeId, transaction)
    : []
  const timeline = hasPublicDetail
    ? await selectCopyrightPublicNoticeTimeline(noticeId, timelineAudience, transaction)
    : []
  if (head.jurisdiction === 'eu_dsa') {
    // ast-grep-ignore: no-three-sequential-awaits -- transaction must finish and commit before reading EU redress config from Valkey
    const euData = await readEuParticipantCaseData(head, currentUser.id, transaction)
    await transaction.commit()
    const eu = await buildEuParticipantCase(head, euData)
    return {
      id: head.id,
      jurisdiction: head.jurisdiction,
      received_at: head.received_at,
      accepted_at: head.accepted_at,
      provisional_withholding_at: head.provisional_withholding_at,
      target_count: hasPublicDetail ? head.target_count : 0,
      claimant: hasPublicDetail ? head.claimant : null,
      targets,
      timeline,
      viewer_role: head.viewer_role,
      respondable_target_ids: [],
      submissions: euData.submissions,
      statements: euData.statements,
      eu,
    }
  }
  const submissions = await selectParticipantNoticeSubmissions(
    noticeId,
    currentUser.id,
    head.viewer_role === 'staff',
    transaction,
  )
  const respondableTargetIds =
    head.jurisdiction === 'us_dmca'
      ? await selectParticipantRespondableTargetIds(noticeId, currentUser.id, transaction)
      : []
  const statements = await selectCopyrightParticipantStatements(
    noticeId,
    currentUser.id,
    head.viewer_role,
    transaction,
  )
  await transaction.commit()
  return {
    id: head.id,
    jurisdiction: head.jurisdiction,
    received_at: head.received_at,
    accepted_at: head.accepted_at,
    provisional_withholding_at: head.provisional_withholding_at,
    target_count: head.target_count,
    claimant: head.claimant,
    targets,
    timeline,
    statements,
    viewer_role: head.viewer_role,
    respondable_target_ids: respondableTargetIds,
    submissions,
  }
}

export async function selectCopyrightNoticeViewerRole(
  noticeId: string,
  currentUser: PrivateUser,
  query: QueryExecutor,
  options: { jurisdiction?: 'eu_dsa'; skipRole?: boolean } = {},
): Promise<{
  id: string
  jurisdiction: string
  role: 'claimant' | 'poster' | 'staff' | null
} | null> {
  const canReview = currentUserCanReviewCopyrightNotices(currentUser)
  const jurisdiction = options.jurisdiction ?? null
  const skipRole = options.skipRole ?? false
  const viewerSql = sql`/* getCopyrightNoticeViewerRole */
    SELECT
      notice.id,
      notice.jurisdiction,
      CASE
        WHEN ${skipRole} THEN NULL
        WHEN ${canReview} THEN 'staff'
        WHEN notice.claimant_user_id = ${currentUser.id} THEN 'claimant'
        WHEN EXISTS (
          SELECT 1 FROM copyright_notice_targets target
          CROSS JOIN LATERAL `
  viewerSql.append(copyrightPlacementPartiesSql('respond'))
  viewerSql.append(sql` party
          WHERE target.copyright_notice_id = notice.id AND party.user_id = ${currentUser.id}
        ) THEN 'poster'
        ELSE NULL
      END AS role
    FROM copyright_notices notice
    WHERE notice.id = ${noticeId}
      AND (${jurisdiction}::copyright_jurisdictions IS NULL OR notice.jurisdiction = ${jurisdiction}::copyright_jurisdictions)
  `)
  const { rows } = await query<{
    id: string
    jurisdiction: string
    role: 'claimant' | 'poster' | 'staff' | null
  }>(viewerSql)
  return rows[0] ?? null
}

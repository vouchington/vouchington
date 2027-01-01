import { beginTransaction, read, write, type QueryExecutor } from '@data-stores/psql'
import { copyrightPlacementPartiesSql } from '@data-stores/psql/copyright-placement-parties'
import sql from 'sql-template-strings'
import type { PrivateUser } from '@services/users/types'
import { currentUserCanReviewCopyrightNotices } from './authorization.mts'
import {
  selectParticipantNoticeSubmissions,
  selectParticipantRespondableTargetIds,
} from './bounded-reads.mts'
import { selectCopyrightParticipantStatements } from './participant-statements.mts'
import { getCopyrightPublicNoticeDetail } from './read-models.mts'
import type { CopyrightParticipantNoticeDetail } from './read-models-notice-types.mts'
import { getEuParticipantNoticeDetail } from './read-models-territorial.mts'

export async function getCopyrightParticipantNoticeDetail(
  noticeId: string,
  currentUser: PrivateUser,
): Promise<CopyrightParticipantNoticeDetail | null> {
  const viewerRole = await getCopyrightNoticeViewerRole(noticeId, currentUser)
  if (!viewerRole) return null
  const { rows: jurisdictions } = await read<{
    jurisdiction: string
  }>(sql`/* getCopyrightParticipantNoticeJurisdiction */
    SELECT jurisdiction FROM copyright_notices WHERE id = ${noticeId}
  `)
  if (jurisdictions[0]?.jurisdiction === 'eu_dsa')
    return getEuParticipantNoticeDetail(
      noticeId,
      currentUser,
      viewerRole,
      await getCopyrightPublicNoticeDetail(noticeId, viewerRole === 'staff' ? 'staff' : 'member'),
    )
  const detail = await getCopyrightPublicNoticeDetail(
    noticeId,
    viewerRole === 'staff' ? 'staff' : 'member',
  )
  if (!detail) return null
  await using transaction = await beginTransaction()
  const [submissions, respondableTargetIds] = await Promise.all([
    selectParticipantNoticeSubmissions(
      noticeId,
      currentUser.id,
      viewerRole === 'staff',
      transaction,
    ),
    selectParticipantRespondableTargetIds(noticeId, currentUser.id, transaction),
  ])
  const statements = await selectCopyrightParticipantStatements(
    noticeId,
    currentUser.id,
    viewerRole,
    transaction,
  )
  await transaction.commit()
  return {
    ...detail,
    statements,
    viewer_role: viewerRole,
    respondable_target_ids: detail.jurisdiction === 'us_dmca' ? respondableTargetIds : [],
    submissions,
  }
}

export async function selectCopyrightNoticeViewerRole(
  noticeId: string,
  currentUser: PrivateUser,
  query: QueryExecutor,
  options: { jurisdiction?: 'eu_dsa'; skipRole?: boolean } = {},
): Promise<{ id: string; role: 'claimant' | 'poster' | 'staff' | null } | null> {
  const canReview = currentUserCanReviewCopyrightNotices(currentUser)
  const jurisdiction = options.jurisdiction ?? null
  const skipRole = options.skipRole ?? false
  const viewerSql = sql`/* getCopyrightNoticeViewerRole */
    SELECT
      notice.id,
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
    role: 'claimant' | 'poster' | 'staff' | null
  }>(viewerSql)
  return rows[0] ?? null
}

export async function getCopyrightNoticeViewerRole(
  noticeId: string,
  currentUser: PrivateUser,
): Promise<'claimant' | 'poster' | 'staff' | null> {
  // Read the primary so a notice or participant role change is visible immediately before access checks.
  const row = await selectCopyrightNoticeViewerRole(noticeId, currentUser, write)
  return row?.role ?? null
}

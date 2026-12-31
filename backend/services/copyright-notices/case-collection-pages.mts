import { beginTransaction } from '@data-stores/psql'
import { copyrightPlacementPartiesSql } from '@data-stores/psql/copyright-placement-parties'
import { decodeScopedUuidCursor } from '@modules/pagination'
import { assertNotSuspended } from '@services/users'
import type { PrivateUser } from '@services/users/types'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { currentUserCanReviewCopyrightNotices } from './authorization.mts'
import { selectTerritorialParent } from './case-collection-parent.mts'
import {
  euSettlementCursorScope,
  selectEuParticipantSettlements,
  selectEuStaffSettlements,
} from './read-models-eu-settlements.mts'
import {
  selectTerritorialStaffComplaints,
  territorialComplaintCursorScope,
} from './read-models-staff-territorial-complaints.mts'

export async function listCopyrightTerritorialComplaints(
  currentUser: PrivateUser,
  noticeId: string,
  options: { limit: number; after?: string },
) {
  assertNotSuspended(currentUser)
  assert(currentUserCanReviewCopyrightNotices(currentUser), 403, 'Copyright review staff required')
  await using transaction = await beginTransaction()
  const parent = await selectTerritorialParent(noticeId, transaction)
  if (options.after) assert(parent.decision_id, 400, 'Invalid cursor format')
  const afterId = options.after
    ? decodeScopedUuidCursor(
        options.after,
        territorialComplaintCursorScope(noticeId, parent.decision_id!),
        'Invalid cursor format',
      ).id
    : undefined
  const page = await selectTerritorialStaffComplaints(
    noticeId,
    parent.decision_id,
    parent.decided_at,
    parent.jurisdiction,
    transaction,
    { limit: options.limit, afterId },
  )
  await transaction.commit()
  return page
}

export function listCopyrightEuSettlements(
  currentUser: PrivateUser,
  noticeId: string,
  options: { limit: number; after?: string },
  staffAudit: true,
): Promise<Awaited<ReturnType<typeof selectEuStaffSettlements>>>
export function listCopyrightEuSettlements(
  currentUser: PrivateUser,
  noticeId: string,
  options: { limit: number; after?: string },
  staffAudit?: false,
): Promise<Awaited<ReturnType<typeof selectEuParticipantSettlements>>>
export async function listCopyrightEuSettlements(
  currentUser: PrivateUser,
  noticeId: string,
  options: { limit: number; after?: string },
  staffAudit = false,
) {
  assertNotSuspended(currentUser)
  const canReview = currentUserCanReviewCopyrightNotices(currentUser)
  await using transaction = await beginTransaction()
  const caseSql = sql`
    /* listCopyrightEuSettlements:case */
    SELECT
      notice.id,
      CASE
        WHEN ${staffAudit} THEN NULL
        WHEN ${canReview} THEN 'staff'
        WHEN notice.claimant_user_id = ${currentUser.id} THEN 'claimant'
        WHEN EXISTS (
          SELECT 1 FROM copyright_notice_targets target
          CROSS JOIN LATERAL `
  caseSql.append(copyrightPlacementPartiesSql('respond'))
  caseSql.append(sql` party
          WHERE target.copyright_notice_id = notice.id AND party.user_id = ${currentUser.id}
        ) THEN 'poster'
        ELSE NULL
      END AS role
    FROM copyright_notices notice
    WHERE notice.id = ${noticeId} AND notice.jurisdiction = 'eu_dsa'
  `)
  const { rows: parents } = await transaction<{
    id: string
    role: 'claimant' | 'poster' | 'staff' | null
  }>(caseSql)
  const parent = parents[0]
  assert(parent, 404, 'EU copyright notice not found')
  if (staffAudit) {
    assert(canReview, 403, 'Copyright review staff required')
    const afterId = options.after
      ? decodeScopedUuidCursor(
          options.after,
          euSettlementCursorScope(noticeId, 'staff-audit'),
          'Invalid cursor format',
        ).id
      : undefined
    const page = await selectEuStaffSettlements(noticeId, transaction, {
      limit: options.limit,
      afterId,
    })
    await transaction.commit()
    return page
  }
  const role = parent.role
  assert(role, 403, 'You are not a participant in this copyright notice')
  const staff = role === 'staff'
  const afterId = options.after
    ? decodeScopedUuidCursor(
        options.after,
        euSettlementCursorScope(
          noticeId,
          staff ? 'staff-participant' : 'participant',
          currentUser.id,
        ),
        'Invalid cursor format',
      ).id
    : undefined
  const page = await selectEuParticipantSettlements(noticeId, currentUser.id, staff, transaction, {
    limit: options.limit,
    afterId,
  })
  await transaction.commit()
  return page
}

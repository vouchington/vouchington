import { beginTransaction } from '@data-stores/psql'
import type { PrivateUser } from '@services/users/types'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { lockCopyrightActionGenerationForWrite } from './action-delivery-generation.mts'
import { currentUserCanReviewCopyrightNotices } from './authorization.mts'
import { copyrightEmailThreadChangedError } from './email-thread-write-conflict.mts'

/** Staff can associate forwarded and header-stripped replies without an automatic match. */
export async function associateCopyrightEmailIntakeWithNotice(
  currentUser: PrivateUser,
  intakeId: string,
  noticeId: string,
): Promise<{ copyright_notice: { id: string }; copyright_email_intake: { id: string } }> {
  assert(currentUserCanReviewCopyrightNotices(currentUser), 403, 'Forbidden')
  await using transaction = await beginTransaction()
  await lockCopyrightActionGenerationForWrite(noticeId, transaction)
  // lock-reason: prevents: a newly linked email racing case erasure; writer: the case purge.
  const { rows: notices } = await transaction<{ jurisdiction: string }>(sql`
    /* associateCopyrightEmailIntakeWithNotice:notice */
    SELECT jurisdiction FROM copyright_notices
    WHERE id = ${noticeId} AND evidence_erased_at IS NULL FOR UPDATE
  `)
  assert(notices[0], 404, 'Copyright notice not found')
  assert(
    notices[0].jurisdiction === 'us_dmca' || notices[0].jurisdiction === 'eu_dsa',
    422,
    'Correspondence kind does not apply to this jurisdiction',
  )
  const { rowCount } = await transaction(sql`/* associateCopyrightEmailIntakeWithNotice:link */
    UPDATE copyright_notice_email_intakes
    SET copyright_notice_id = ${noticeId}, link_kind = 'thread', correspondence_action = 'pending'
    WHERE id = ${intakeId} AND copyright_notice_id IS NULL
      AND erased_at IS NULL AND raw_storage_object_id IS NOT NULL AND review_decision IS NULL
  `)
  if (!rowCount) {
    const { rows } = await transaction(sql`/* associateCopyrightEmailIntakeWithNotice:exists */
      SELECT 1 FROM copyright_notice_email_intakes WHERE id = ${intakeId} AND erased_at IS NULL
    `)
    assert(rows[0], 404, 'Copyright email intake not found')
    throw copyrightEmailThreadChangedError()
  }
  await transaction(sql`/* associateCopyrightEmailIntakeWithNotice:audit */
    INSERT INTO copyright_notice_lifecycle_changes (
      copyright_notice_id, change_type, changed_by_id, copyright_notice_email_intake_id
    ) VALUES (${noticeId}, 'email_intake_manually_associated', ${currentUser.id}, ${intakeId})
  `)
  await transaction.commit()
  return { copyright_notice: { id: noticeId }, copyright_email_intake: { id: intakeId } }
}

import { randomUUID } from 'node:crypto'
import { createTestUser } from './index.mts'
import { beginTransaction, read, write } from '@data-stores/psql'
import type { TransactionQuery } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import type { PrivateUser } from '../services/users/types.mts'
import { searchCopyrightNoticeAssociationTargets } from '../services/copyright-notices/association-search.mts'
import { maintainCopyrightEmailThreadLinkActivity } from '../services/copyright-notices/email-thread-link-activity.mts'

/** The smallest accepted case row for a staff association boundary. */
export async function createCopyrightNoticeForManualAssociation(
  accepted = true,
  jurisdiction: 'us_dmca' | 'eu_dsa' | 'uk' | 'other' = 'us_dmca',
  workDescription = `work-${randomUUID()}`,
  noticeId?: string,
  claimantDisplayName: string | null = null,
  receivedAt?: Date,
): Promise<string> {
  const { rows } = await write<{ id: string }>(sql`
    /* createCopyrightNoticeForManualAssociation */
    INSERT INTO copyright_notices (
      id, jurisdiction, legal_basis, received_at, accepted_at,
      claimant_display_name, claimant_contact_ciphertext, work_description, policy_version
    ) VALUES (
      COALESCE(${noticeId ?? null}::uuid, uuidv7()), ${jurisdiction}, 'copyright',
      COALESCE(${receivedAt ?? null}::timestamptz, CURRENT_TIMESTAMP),
      CASE WHEN ${accepted} THEN CURRENT_TIMESTAMP ELSE NULL END,
      ${claimantDisplayName}, ${`cipher-${randomUUID()}`}, ${workDescription}, 'test-v1'
    ) RETURNING id
  `)
  return rows[0]!.id
}

/** Commit the staff association prerequisite before exercising an already-linked rejection. */
export async function seedCopyrightApiManualAssociation(intakeId: string, noticeId: string) {
  const reviewer = await createTestUser({ extraRoles: ['moderator'] })
  await using transaction = await beginTransaction()
  await transaction(sql`/* seedCopyrightApiManualAssociation:link */
    INSERT INTO copyright_notice_email_intake_notice_links (
      copyright_notice_email_intake_receipt_id, copyright_notice_id, link_kind, correspondence_action
    ) VALUES (${intakeId}, ${noticeId}, 'thread', 'pending')`)
  await transaction(sql`/* seedCopyrightApiManualAssociation:event */
    INSERT INTO copyright_notice_lifecycle_changes (
      copyright_notice_id, change_type, copyright_notice_email_intake_receipt_id, changed_by_id
    ) VALUES (${noticeId}, 'email_intake_manually_associated', ${intakeId}, ${reviewer.id})`)
  await maintainCopyrightEmailThreadLinkActivity(transaction, { noticeId, intakeId })
  await transaction.commit()
  return {
    links: [{ copyright_notice_id: noticeId, link_kind: 'thread' }],
    events: [
      {
        copyright_notice_id: noticeId,
        changed_by_id: reviewer.id,
        copyright_notice_email_intake_receipt_id: intakeId,
      },
    ],
  }
}

/** Read only the immutable staff association event for this intake. */
export async function readCopyrightEmailManualAssociationEvent(intakeId: string) {
  const { rows } = await read<{
    copyright_notice_id: string
    changed_by_id: string
    copyright_notice_email_intake_receipt_id: string
  }>(sql`
    /* readCopyrightEmailManualAssociationEvent */
    SELECT copyright_notice_id, changed_by_id, copyright_notice_email_intake_receipt_id
    FROM copyright_notice_lifecycle_changes
    WHERE copyright_notice_email_intake_receipt_id = ${intakeId}
      AND change_type = 'email_intake_manually_associated'
  `)
  return rows
}

export async function readCopyrightEmailManualAssociationReview(intakeId: string) {
  const { rows } = await read<{ copyright_notice_id: string; action: string }>(sql`
    /* readCopyrightEmailManualAssociationReview */
    SELECT copyright_notice_id, correspondence_action AS action
    FROM copyright_notice_email_intake_notice_links
    WHERE copyright_notice_email_intake_receipt_id = ${intakeId}
      AND correspondence_action IS NOT NULL
  `)
  return rows
}

/** Exercise the actor and case/intake FK constraints without bypassing the real table. */
export function insertCopyrightEmailManualAssociationEvent(
  noticeId: string,
  intakeId: string,
  actorId: string | null,
) {
  return write(sql`
    /* insertCopyrightEmailManualAssociationEvent */
    INSERT INTO copyright_notice_lifecycle_changes (
      copyright_notice_id, change_type, changed_by_id, copyright_notice_email_intake_receipt_id
    ) VALUES (${noticeId}, 'email_intake_manually_associated', ${actorId}, ${intakeId})
  `)
}

/** Hold the case row as the retention sweep does before recording erasure. */
export async function markTestCopyrightNoticeErased(
  noticeId: string,
  transaction: TransactionQuery,
): Promise<void> {
  await transaction(sql`/* markTestCopyrightNoticeErased:lock */
    SELECT id FROM copyright_notices WHERE id = ${noticeId} FOR UPDATE`)
  await transaction(sql`/* markTestCopyrightNoticeErased:fact */
    UPDATE copyright_notices SET evidence_erased_at = clock_timestamp()
    WHERE id = ${noticeId}`)
}

/** Commit the erasure fact before a new inbound reply is parsed. */
export async function markTestCopyrightNoticeErasedAndCommit(noticeId: string): Promise<void> {
  await using transaction = await beginTransaction()
  await markTestCopyrightNoticeErased(noticeId, transaction)
  await transaction.commit()
}

/** Runs the real search under a transaction-local session timezone, then rolls it back. */
export async function searchTestCopyrightAssociationsInTimeZone(
  currentUser: PrivateUser,
  query: string,
  after: string,
  timeZone: 'America/Los_Angeles' | 'Asia/Tokyo',
) {
  await using transaction = await beginTransaction()
  await transaction(sql`/* searchTestCopyrightAssociationsInTimeZone */
    SELECT set_config('TimeZone', ${timeZone}, true)`)
  return await searchCopyrightNoticeAssociationTargets(currentUser, query, after, {
    query: transaction,
  })
}

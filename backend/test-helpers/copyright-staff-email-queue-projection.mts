import { write } from '@data-stores/psql'
import type { QueryExecutor } from '@data-stores/psql/types'
import sql from 'sql-template-strings'

/**
 * Fixture-only sync for seed data written directly instead of through the service writers.
 * Service tests must not use it: re-deriving the projection hides a writer that forgets to update it.
 */
export async function projectCopyrightStaffEmailQueueFixtures(
  intakeIds: string[] | null,
  query: QueryExecutor = write,
): Promise<void> {
  await query(sql`/* projectCopyrightStaffEmailQueueFixtures */
    INSERT INTO copyright_notice_email_intake_queue_states (
      id, received_at, is_visible, is_awaiting_review, has_failed_rejection_reply, has_failed_information_reply
    )
    SELECT id, received_at, is_visible, is_awaiting_review, has_failed_rejection_reply, has_failed_information_reply
    FROM fn_copyright_email_intake_queue_facts(${intakeIds}::uuid[])
    ON CONFLICT (id) DO UPDATE SET
      is_visible = EXCLUDED.is_visible,
      is_awaiting_review = EXCLUDED.is_awaiting_review,
      has_failed_rejection_reply = EXCLUDED.has_failed_rejection_reply,
      has_failed_information_reply = EXCLUDED.has_failed_information_reply
  `)
}

/** Removes projection rows, as when a release that never maintained them admitted the intakes. */
export async function deleteCopyrightStaffEmailQueueRowsForTest(
  intakeIds: string[],
  query: QueryExecutor = write,
): Promise<void> {
  await query(sql`/* deleteCopyrightStaffEmailQueueRowsForTest */
    DELETE FROM copyright_notice_email_intake_queue_states WHERE id = ANY(${intakeIds}::uuid[])
  `)
}

/** The intake ids among `intakeIds` that currently have a projection row. */
export async function readCopyrightStaffEmailQueueRowIdsForTest(
  intakeIds: string[],
  query: QueryExecutor = write,
): Promise<string[]> {
  const { rows } = await query<{ id: string }>(sql`/* readCopyrightStaffEmailQueueRowIdsForTest */
    SELECT id FROM copyright_notice_email_intake_queue_states
    WHERE id = ANY(${intakeIds}::uuid[]) ORDER BY id
  `)
  return rows.map(row => row.id)
}

/** Makes a projection row stale, as when a release that never maintained it reviewed the intake. */
export async function staleCopyrightStaffEmailQueueRowForTest(
  intakeId: string,
  query: QueryExecutor = write,
): Promise<void> {
  await query(sql`/* staleCopyrightStaffEmailQueueRowForTest */
    UPDATE copyright_notice_email_intake_queue_states
    SET is_awaiting_review = false, has_failed_rejection_reply = true, is_visible = false
    WHERE id = ${intakeId}
  `)
}

/** Sets only the failed information reply bit, so a repair must notice that one fact alone. */
export async function failCopyrightStaffEmailQueueInformationReplyForTest(
  intakeId: string,
  query: QueryExecutor = write,
): Promise<void> {
  await query(sql`/* failCopyrightStaffEmailQueueInformationReplyForTest */
    UPDATE copyright_notice_email_intake_queue_states SET has_failed_information_reply = true
    WHERE id = ${intakeId}
  `)
}

export type CopyrightStaffEmailQueueRowForTest = {
  id: string
  is_visible: boolean
  is_awaiting_review: boolean
  has_failed_rejection_reply: boolean
  has_failed_information_reply: boolean
}

/** Projection rows with their `xmin`, which changes only when a row is written. */
export async function readCopyrightStaffEmailQueueRowsForTest(
  intakeIds: string[],
  query: QueryExecutor = write,
): Promise<Array<CopyrightStaffEmailQueueRowForTest & { xmin: string }>> {
  const { rows } = await query<CopyrightStaffEmailQueueRowForTest & { xmin: string }>(
    sql`/* readCopyrightStaffEmailQueueRowsForTest */
    SELECT id, is_visible, is_awaiting_review, has_failed_rejection_reply,
      has_failed_information_reply, xmin::text AS xmin
    FROM copyright_notice_email_intake_queue_states WHERE id = ANY(${intakeIds}::uuid[]) ORDER BY id
  `,
  )
  return rows
}

/** Resets a projection row to the values a release that never maintained it leaves behind. */
export async function resetCopyrightStaffEmailQueueRowToOldReleaseForTest(
  intakeId: string,
  query: QueryExecutor = write,
): Promise<void> {
  await query(sql`/* resetCopyrightStaffEmailQueueRowToOldReleaseForTest */
    UPDATE copyright_notice_email_intake_queue_states
    SET is_awaiting_review = true, has_failed_rejection_reply = false, has_failed_information_reply = false
    WHERE id = ${intakeId}
  `)
}

/** Lets the next failure of a reply reach its terminal state without five real attempts. */
export async function setCopyrightDeliveryAttemptsForTest(
  intentId: string,
  attempts: number,
  query: QueryExecutor = write,
): Promise<void> {
  await query(sql`/* setCopyrightDeliveryAttemptsForTest */
    UPDATE copyright_notice_delivery_work_items SET attempt_count = ${attempts} WHERE id = ${intentId}
  `)
}

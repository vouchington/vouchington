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

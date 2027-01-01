import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'

export interface ReportedNote {
  distributionId: string
  /** Null once the sender has withdrawn the note. */
  note: string | null
}

/**
 * The sender note on one of the reporter's own deliveries, or undefined when the reporter did not
 * receive a note there from that sender. Blocking or muting the sender afterwards does not take
 * away the right to report what arrived.
 */
export async function getReceivedNote(
  reporterUserId: string,
  senderUserId: string,
  deliveryId: string,
): Promise<ReportedNote | undefined> {
  // The primary, because a note reported as soon as it arrives may not be on a replica yet.
  const { rows } = await write<{ distribution_id: string; note: string | null }>(sql`
    /* getReceivedNote */
    SELECT distribution.id AS distribution_id, distribution.note
    FROM follower_distribution_deliveries ledger
    JOIN follower_distributions distribution ON distribution.id = ledger.distribution_id
    WHERE ledger.recipient_user_id = ${reporterUserId}
      AND ledger.delivery_id = ${deliveryId}
      AND distribution.sender_user_id = ${senderUserId}
      AND (distribution.note IS NOT NULL OR distribution.deleted_at IS NOT NULL)
  `)
  const row = rows[0]
  return row && { distributionId: row.distribution_id, note: row.note }
}

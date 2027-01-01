import { write, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'

export interface ReportedNote {
  distributionId: string
  /** Null once the sender has withdrawn the note. */
  note: string | null
}

/**
 * The sender note on one of the reporter's own deliveries from that sender, or undefined when there
 * is none. A deleted delivery is accepted even without a note, with a null note, because a
 * withdrawn share or send may have lost the note the reporter saw. Blocking or muting the sender
 * afterwards does not take away the right to report what arrived. Reads on `options.query` when
 * supplied, so a caller holding a transaction does not need a second pool connection.
 */
export async function getReceivedNote(
  reporterUserId: string,
  senderUserId: string,
  deliveryId: string,
  options?: { query: TransactionQuery },
): Promise<ReportedNote | undefined> {
  // The primary, because a note reported as soon as it arrives may not be on a replica yet.
  const { rows } = await write<{ distribution_id: string; note: string | null }>(
    sql`
    /* getReceivedNote */
    SELECT distribution.id AS distribution_id, distribution.note
    FROM follower_distribution_deliveries ledger
    JOIN follower_distributions distribution ON distribution.id = ledger.distribution_id
    WHERE ledger.recipient_user_id = ${reporterUserId}
      AND ledger.delivery_id = ${deliveryId}
      AND distribution.sender_user_id = ${senderUserId}
      AND (distribution.note IS NOT NULL OR distribution.deleted_at IS NOT NULL)
  `,
    options,
  )
  const row = rows[0]
  return row && { distributionId: row.distribution_id, note: row.note }
}

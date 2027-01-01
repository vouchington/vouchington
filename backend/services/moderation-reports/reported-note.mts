import { visibleSharerQuery } from '@services/users/visible-sharer'
import type { BasicUser } from '@services/users/types'
import { write, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'

export interface ReportedNote {
  distributionId?: string
  vouchNoteId?: string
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

export async function getReportableVouchNote(
  viewer: BasicUser,
  author: string,
  noteId: string,
  options?: { query: TransactionQuery },
): Promise<ReportedNote | undefined> {
  // no-mistakes-disable-next-line postgres-bounded-statements: note id selects one row and both URL and hostname joins use their primary keys (jongleberry/no-mistakes#8885).
  const { rows } = await write<{ id: string; note: string }>(
    sql`/* getReportableVouchNote */ WITH visible AS (`.append(
      visibleSharerQuery(viewer, author, true),
    ).append(sql`)
    SELECT n.id, n.note FROM url_vouch_notes n
    JOIN visible ON visible.id = n.user_id
    JOIN urls u ON u.id = n.url_id
    JOIN url_hostnames h ON h.id = u.hostname_id
    WHERE n.id = ${noteId} AND NOT h.is_blocked AND n.user_id <> ${viewer.id}
      AND EXISTS (SELECT 1 FROM relation__user__vouch__url v JOIN urls address ON address.id=v.object_id
        WHERE v.subject_id=n.user_id AND v.deleted_at IS NULL AND (address.id=n.url_id OR address.canonical_url_id=n.url_id))`),
    options,
  )
  const row = rows[0]
  return row && { vouchNoteId: row.id, note: row.note }
}

/** A cleared and newly authored note has a different id and cannot be removed by an old report. */
export async function removeReportedVouchNote(reportId: string) {
  await write(sql`/* removeReportedVouchNote */
    DELETE FROM url_vouch_notes n USING moderation_reports r
    WHERE r.id = ${reportId} AND r.url_vouch_note_id = n.id AND r.reported_user_id = n.user_id
  `)
}

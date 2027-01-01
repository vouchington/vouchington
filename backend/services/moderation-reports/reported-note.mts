import { recordModeratorAction } from '@services/moderator-actions'
import { visibleSharerQuery } from '@services/users/visible-sharer'
import type { BasicUser } from '@services/users/types'
import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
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
  const { rows } = await write<{ id: string; note: string }>(
    sql`/* getReportableVouchNote */ WITH visible AS (`.append(
      visibleSharerQuery(viewer, author, true),
    ).append(sql`)
    SELECT n.id, n.note FROM url_vouch_notes n
    JOIN visible ON visible.id = n.user_id
    JOIN urls u ON u.id = n.url_id
    JOIN urls page ON page.id=COALESCE(u.canonical_url_id,u.id)
    JOIN url_hostnames h ON h.id = page.hostname_id
    WHERE n.id = ${noteId} AND NOT h.is_blocked AND n.user_id <> ${viewer.id}
      AND EXISTS (SELECT 1 FROM relation__user__vouch__url v
        WHERE v.subject_id=n.user_id AND v.deleted_at IS NULL AND v.object_id=n.url_id)
      AND NOT EXISTS (SELECT 1 FROM url_vouch_notes other JOIN urls a ON a.id=other.url_id
        WHERE other.user_id=n.user_id AND other.id < n.id AND COALESCE(a.canonical_url_id,a.id)=page.id)`),
    options,
  )
  const row = rows[0]
  return row && { vouchNoteId: row.id, note: row.note }
}

/** A cleared and newly authored note has a different id and cannot be removed by an old report. */
export async function removeReportedVouchNote(reportId: string, actorId: string) {
  await using query = await beginTransaction()
  const { rows } = await query<{ user_id: string }>(sql`/* removeReportedVouchNote */
    DELETE FROM url_vouch_notes n USING moderation_reports r
    WHERE r.id = ${reportId} AND r.url_vouch_note_id = n.id AND r.reported_user_id = n.user_id
    RETURNING n.user_id
  `)
  if (rows[0])
    await recordModeratorAction(
      actorId,
      {
        actionType: 'remove',
        targetUserId: rows[0].user_id,
        reportId,
        metadata: { target: 'url_vouch_note' },
      },
      { query },
    )
  await query.commit()
}

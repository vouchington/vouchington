import type { TransactionQuery } from '@data-stores/psql/types'
import sql from 'sql-template-strings'

export const COPYRIGHT_EMAIL_ANCESTOR_LIVE_PATHS = {
  reply: ['reply_live_intake_id', 'ancestor_message_intake_receipt_id'],
  ancestor: ['ancestor_live_intake_id', 'reply_message_intake_receipt_id'],
} as const

/** Drain the indexed head. Retained edges leave the live-owner index once detached. */
export async function drainCopyrightEmailAncestorOwnership(
  query: TransactionQuery,
  intakeId: string,
  direction: 'reply' | 'ancestor',
  limit: number,
  preserve: 'case' | 'all',
): Promise<number> {
  if (!Number.isInteger(limit) || limit < 1 || limit > 5000)
    throw new Error('Invalid copyright ancestry page size')
  const [liveColumn, neighborColumn] = COPYRIGHT_EMAIL_ANCESTOR_LIVE_PATHS[direction]
  // ANY supplies the tuple-ID scan when a bounded IN alone plans a whole-table join.
  // Both predicates read the same materialized page and the IN makes each write's bound explicit.
  const page = sql`/* drainCopyrightEmailAncestorOwnership */
    WITH page AS MATERIALIZED (
      SELECT edge.ctid AS edge_tid, edge.`
    .append(neighborColumn)
    .append(sql` AS neighbor_id,
        (${preserve === 'all'} OR (
          SELECT true FROM copyright_notice_email_intake_notice_links link
          JOIN copyright_notice_email_intake_receipts receipt ON receipt.id = link.copyright_notice_email_intake_receipt_id
          WHERE link.copyright_notice_email_intake_receipt_id = edge.`)
    .append(neighborColumn)
    .append(sql`
            AND receipt.erased_at IS NULL
        ) IS TRUE) AS retain
      FROM copyright_notice_email_message_ancestors edge
      WHERE edge.`)
    .append(liveColumn)
    .append(sql` = ${intakeId}
      ORDER BY edge.`)
    .append(neighborColumn)
    .append(sql` LIMIT ${limit}
    ), detached AS (
      UPDATE copyright_notice_email_message_ancestors edge
      SET `)
    .append(liveColumn).append(sql` = NULL
      WHERE edge.ctid = ANY(ARRAY(SELECT edge_tid FROM page WHERE retain))
        AND edge.ctid IN (SELECT edge_tid FROM page WHERE retain LIMIT ${limit})
    ), removed AS (
      DELETE FROM copyright_notice_email_message_ancestors edge
      WHERE edge.ctid = ANY(ARRAY(SELECT edge_tid FROM page WHERE NOT retain))
        AND edge.ctid IN (SELECT edge_tid FROM page WHERE NOT retain LIMIT ${limit})
    ) SELECT neighbor_id FROM page`)
  const { rows } = await query(page)
  return rows.length
}

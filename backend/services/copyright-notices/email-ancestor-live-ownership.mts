import type { TransactionQuery } from '@data-stores/psql/types'
import sql from 'sql-template-strings'

/** Drain the indexed head. Retained edges leave the live-owner index once detached. */
export async function drainCopyrightEmailAncestorOwnership(
  query: TransactionQuery,
  intakeId: string,
  direction: 'reply' | 'ancestor',
  limit: number,
  preserve: 'case' | 'all',
): Promise<number> {
  const liveColumn = direction === 'reply' ? 'reply_live_intake_id' : 'ancestor_live_intake_id'
  const neighborColumn =
    direction === 'reply' ? 'ancestor_message_intake_receipt_id' : 'reply_message_intake_receipt_id'
  const page = sql`/* drainCopyrightEmailAncestorOwnership */
    WITH page AS MATERIALIZED (
      SELECT edge.`
    .append(neighborColumn)
    .append(sql` AS neighbor_id,
        (${preserve === 'all'} OR EXISTS (
          SELECT 1 FROM copyright_notice_email_intake_notice_links link
          JOIN copyright_notice_email_intake_receipts receipt ON receipt.id = link.copyright_notice_email_intake_id
          WHERE link.copyright_notice_email_intake_id = edge.`)
    .append(neighborColumn)
    .append(sql`
            AND receipt.erased_at IS NULL
        )) AS retain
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
    .append(liveColumn)
    .append(sql` = NULL FROM page
      WHERE edge.`)
    .append(liveColumn)
    .append(sql` = ${intakeId}
        AND edge.`)
    .append(neighborColumn)
    .append(sql` = page.neighbor_id AND page.retain
    ), removed AS (
      DELETE FROM copyright_notice_email_message_ancestors edge USING page
      WHERE edge.`)
    .append(liveColumn)
    .append(sql` = ${intakeId}
        AND edge.`)
    .append(neighborColumn).append(sql` = page.neighbor_id AND NOT page.retain
    ) SELECT neighbor_id FROM page`)
  const { rows } = await query(page)
  return rows.length
}

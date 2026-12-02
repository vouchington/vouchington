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
  if (!Number.isInteger(limit) || limit < 1 || limit > 5000)
    throw new Error('Invalid copyright ancestry page size')
  const liveColumn = direction === 'reply' ? 'reply_live_intake_id' : 'ancestor_live_intake_id'
  const neighborColumn =
    direction === 'reply' ? 'ancestor_message_intake_receipt_id' : 'reply_message_intake_receipt_id'
  const page = sql`/* drainCopyrightEmailAncestorOwnership */
    WITH page AS MATERIALIZED (
      SELECT edge.ctid AS edge_tid, edge.`
    .append(neighborColumn)
    .append(sql` AS neighbor_id,
        (${preserve === 'all'} OR EXISTS (
          SELECT 1 FROM copyright_notice_email_intake_notice_links link
          JOIN copyright_notice_email_intake_receipts receipt ON receipt.id = link.copyright_notice_email_intake_receipt_id
          WHERE link.copyright_notice_email_intake_receipt_id = edge.`)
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
      -- no-mistakes-bound postgres-bounded-statements rows<=5000: The materialized LIMIT page contains one tuple ID per selected edge.
      UPDATE copyright_notice_email_message_ancestors edge
      SET `)
    .append(liveColumn).append(sql` = NULL FROM page
      WHERE edge.ctid = page.edge_tid AND page.retain
    ), removed AS (
      DELETE FROM copyright_notice_email_message_ancestors edge
      WHERE edge.ctid = ANY(ARRAY(SELECT edge_tid FROM page WHERE NOT retain))
    ) SELECT neighbor_id FROM page`)
  const { rows } = await query(page)
  return rows.length
}

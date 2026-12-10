import sql, { type SQLStatement } from 'sql-template-strings'
import { COPYRIGHT_STAFF_EMAIL_QUEUE_INSPECTED_ROW_MAX } from './config.mts'
import {
  copyrightEmailAncestorNoticeConflictSql,
  copyrightEmailDuplicateMessageIdSql,
  copyrightEmailReplyReferenceSql,
} from './email-thread-review-path.mts'

export function copyrightEmailIntakeAwaitingReviewSql(): SQLStatement {
  return sql`
    EXISTS (
      SELECT 1 FROM copyright_notice_email_intake_receipts receipt
      LEFT JOIN copyright_notice_email_intake_notice_links link
        ON link.copyright_notice_email_intake_id = receipt.id
      WHERE receipt.id = intake.id AND fn_copyright_email_intake_awaiting_review(
        receipt.review_decision, link.link_kind, link.correspondence_action
      )
    )
  `
}

export function buildCopyrightStaffEmailIntakeQueueTail(options: {
  limit: number
  after?: { timestamp: string; id: string }
  intakeIds?: readonly string[]
  inspectedRowCap: number
  maxGraphRows: number
}): { tail: SQLStatement; afterParameterOffset: number } {
  const query = copyrightEmailDuplicateMessageIdSql()
  query.append(sql` AS has_duplicate_message_id, `)
  query.append(copyrightEmailAncestorNoticeConflictSql(options.maxGraphRows))
  query.append(sql` AS has_ancestor_notice_conflict, `)
  query.append(copyrightEmailReplyReferenceSql())
  query.append(sql` AS has_reply_reference
    FROM (
      SELECT id, received_at FROM copyright_notice_email_intake_queue_states
      WHERE is_visible AND (is_awaiting_review OR has_failed_rejection_reply OR has_failed_information_reply)`)
  if (options.intakeIds) query.append(sql` AND id = ANY(${[...options.intakeIds]}::uuid[])`)
  const afterParameterOffset = query.values.length
  if (options.after) {
    query.append(sql`
      AND (received_at, id) > (${options.after.timestamp}::timestamptz, ${options.after.id}::uuid)`)
  }
  query.append(sql`
      ORDER BY received_at, id
      LIMIT LEAST(
        ${options.inspectedRowCap}::integer,
        ${COPYRIGHT_STAFF_EMAIL_QUEUE_INSPECTED_ROW_MAX}::integer,
        ${options.limit + 1}::integer
      )
    ) queued
    JOIN LATERAL (
      SELECT id, current_recommendation_identity_id
      FROM copyright_notice_email_intakes WHERE id = queued.id
      LIMIT 1
    ) intake ON true
    LEFT JOIN LATERAL (
      SELECT status FROM copyright_notice_email_intake_parses
      WHERE copyright_notice_email_intake_id = intake.id
      LIMIT 1
    ) parse ON true
    LEFT JOIN LATERAL (
      SELECT link_kind, correspondence_action, copyright_notice_id
      FROM copyright_notice_email_intake_notice_links
      WHERE copyright_notice_email_intake_id = intake.id
      LIMIT 1
    ) link ON true
    LEFT JOIN LATERAL (
      SELECT id, state, bounced_at, failed_at, updated_at
      FROM copyright_notice_delivery_work_items
      WHERE copyright_notice_email_intake_receipt_id = intake.id
        AND delivery_kind IN ('email_intake_rejected', 'email_intake_needs_information')
        AND state IN ('failed', 'bounced')
      ORDER BY delivery_kind
      LIMIT 1
    ) reply ON true
    ORDER BY queued.received_at, queued.id
  `)
  return { tail: query, afterParameterOffset }
}

import sql, { type SQLStatement } from 'sql-template-strings'
import { COPYRIGHT_STAFF_EMAIL_QUEUE_INSPECTED_ROW_MAX } from './config.mts'
import {
  copyrightEmailAncestorNoticeConflictSql,
  copyrightEmailDuplicateMessageIdSql,
  copyrightEmailReplyReferenceSql,
} from './email-thread-review-path.mts'

function linkBlocksReviewSql(): SQLStatement {
  return sql`(link.link_kind <> 'thread' OR link.correspondence_action IN ('admitted', 'rejected'))`
}

/**
 * The email-review queue's rule for an intake still waiting for staff, bound to the outer alias
 * `intake`: no intake review, and either no notice link or a thread link whose correspondence was
 * neither admitted nor rejected. The parse row is not part of the rule, so an intake whose parse
 * never landed still waits. The queue applies the same link rule to its joined row.
 */
export function copyrightEmailIntakeAwaitingReviewSql(): SQLStatement {
  return sql`
    EXISTS (
      SELECT 1 FROM copyright_notice_email_intake_receipts receipt
      WHERE receipt.id = intake.id AND receipt.review_decision IS NULL
    )
    AND NOT EXISTS (
      SELECT 1 FROM copyright_notice_email_intake_notice_links link
      WHERE link.copyright_notice_email_intake_id = intake.id
        AND `.append(linkBlocksReviewSql()).append(sql`
    )
  `)
}

export function buildCopyrightStaffEmailIntakeQueueQuery(options: {
  limit: number
  after?: { timestamp: string; id: string }
  intakeIds?: readonly string[]
  inspectedRowCap: number
  maxGraphRows: number
}): { query: SQLStatement; afterParameterOffset: number } {
  const cap = () => sql`LEAST(
    ${options.inspectedRowCap}::integer, ${COPYRIGHT_STAFF_EMAIL_QUEUE_INSPECTED_ROW_MAX}::integer
  )`
  const query = sql`/* searchCopyrightStaffEmailIntakes */
    SELECT intake.id, intake.received_at, COALESCE(parse.status::text, 'unparsed') AS parse_status,
      intake.current_recommendation_identity_id AS recommendation_id,
      link.link_kind, link.copyright_notice_id AS linked_notice_id,
      reply.state AS reply_state, COALESCE(reply.bounced_at, reply.failed_at, reply.updated_at) AS reply_since,
      to_char(
        intake.received_at AT TIME ZONE 'UTC',
        'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
      ) AS cursor_received_at,
      matches_filters, reached_scan_cap, `
  query.append(copyrightEmailDuplicateMessageIdSql())
  query.append(sql` AS has_duplicate_message_id, `)
  query.append(copyrightEmailAncestorNoticeConflictSql(options.maxGraphRows))
  query.append(sql` AS has_ancestor_notice_conflict, `)
  query.append(copyrightEmailReplyReferenceSql())
  query.append(sql` AS has_reply_reference
    FROM (
      SELECT id, received_at, current_recommendation_identity_id, raw_storage_object_id,
        row_number() OVER (ORDER BY received_at, id) AS inspected_position
      FROM copyright_notice_email_intakes
      WHERE true`)
  if (options.intakeIds) query.append(sql` AND id = ANY(${[...options.intakeIds]}::uuid[])`)
  const afterParameterOffset = query.values.length
  if (options.after) {
    query.append(sql`
      AND (received_at, id) > (${options.after.timestamp}::timestamptz, ${options.after.id}::uuid)`)
  }
  query
    .append(sql`
      ORDER BY received_at, id
      LIMIT `)
    .append(cap())
    .append(sql`
    ) intake
    LEFT JOIN LATERAL (
      SELECT id, review_decision FROM copyright_notice_email_intake_receipts
      WHERE id = intake.id AND erased_at IS NULL
      LIMIT 1
    ) receipt ON true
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
    -- Keep the last inspected key available even when that intake is filtered out.
    CROSS JOIN LATERAL (
      SELECT (
        intake.raw_storage_object_id IS NOT NULL AND receipt.id IS NOT NULL
        AND ((receipt.review_decision IS NULL AND `)
    .append(linkBlocksReviewSql())
    .append(sql` IS NOT TRUE)
          OR reply.id IS NOT NULL)
      ) AS matches_filters, intake.inspected_position = `)
    .append(cap()).append(sql` AS reached_scan_cap
    ) eligibility
    WHERE matches_filters OR reached_scan_cap
    ORDER BY intake.received_at, intake.id
    LIMIT ${options.limit + 1}
  `)
  return { query, afterParameterOffset }
}

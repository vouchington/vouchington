import sql, { type SQLStatement } from 'sql-template-strings'
import { COPYRIGHT_STAFF_EMAIL_QUEUE_INSPECTED_ROW_MAX } from './config.mts'

export function copyrightEmailIntakeAwaitingReviewSql(): SQLStatement {
  return sql`intake.is_awaiting_review`
}

export function buildCopyrightStaffEmailIntakeQueueTail(options: {
  limit: number
  after?: { timestamp: string; id: string }
  intakeIds?: readonly string[]
  inspectedRowCap: number
}): { tail: SQLStatement; afterParameterOffset: number } {
  const query = sql`intake.reply_references_ciphertext IS NOT NULL AS has_reply_reference
    FROM (
      SELECT id, received_at, parse_status, current_recommendation_identity_id,
        link_kind, copyright_notice_id, reply_references_ciphertext
      FROM copyright_notice_email_intakes
      WHERE erased_at IS NULL AND raw_storage_object_id IS NOT NULL
        AND (is_awaiting_review OR has_failed_rejection_reply OR has_failed_information_reply)`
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
    ) intake
    LEFT JOIN LATERAL (
      SELECT id, state, bounced_at, failed_at, updated_at
      FROM copyright_notice_delivery_work_items
      WHERE copyright_notice_email_intake_id = intake.id
        AND delivery_kind IN ('email_intake_rejected', 'email_intake_needs_information')
        AND state IN ('failed', 'bounced')
      ORDER BY delivery_kind
      LIMIT 1
    ) reply ON true
    ORDER BY intake.received_at, intake.id
  `)
  return { tail: query, afterParameterOffset }
}

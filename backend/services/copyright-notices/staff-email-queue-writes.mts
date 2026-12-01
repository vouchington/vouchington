import sql, { type SQLStatement } from 'sql-template-strings'

/** Append after a `changed_intakes` CTE returning the reviewed intake IDs. */
export function closeCopyrightStaffEmailQueueReviewSql(): SQLStatement {
  return sql`, closed_queue_reviews AS (
    UPDATE copyright_notice_email_intake_queue_states
    SET is_awaiting_review = false
    WHERE is_awaiting_review AND id IN (SELECT id FROM changed_intakes)
  )
  SELECT id FROM changed_intakes`
}

/** Append after a `changed_intakes` CTE returning the erased intake IDs. */
export function hideCopyrightStaffEmailQueueIntakesSql(): SQLStatement {
  return sql`, hidden_queue_intakes AS (
    UPDATE copyright_notice_email_intake_queue_states
    SET is_visible = false
    WHERE is_visible AND id IN (SELECT id FROM changed_intakes)
  )
  SELECT id FROM changed_intakes`
}

/** Finish a `changed_deliveries` update and project only the reply kinds that actually changed. */
export function projectCopyrightStaffEmailQueueDeliverySql(): SQLStatement {
  return sql`
    RETURNING id, copyright_notice_id, copyright_notice_email_intake_receipt_id, delivery_kind, state
  ), reply_changes AS (
    SELECT copyright_notice_email_intake_receipt_id AS intake_id,
      bool_or(state IN ('failed', 'bounced')) FILTER (WHERE delivery_kind = 'email_intake_rejected') AS rejection_failed,
      bool_or(state IN ('failed', 'bounced')) FILTER (WHERE delivery_kind = 'email_intake_needs_information') AS information_failed
    FROM changed_deliveries
    WHERE delivery_kind IN ('email_intake_rejected', 'email_intake_needs_information')
    GROUP BY copyright_notice_email_intake_receipt_id
  ), projected_replies AS (
    UPDATE copyright_notice_email_intake_queue_states queue
    SET has_failed_rejection_reply = COALESCE(reply.rejection_failed, queue.has_failed_rejection_reply),
      has_failed_information_reply = COALESCE(reply.information_failed, queue.has_failed_information_reply)
    FROM reply_changes reply
    WHERE queue.id = reply.intake_id AND queue.is_visible
      AND (
        COALESCE(reply.rejection_failed, queue.has_failed_rejection_reply) <> queue.has_failed_rejection_reply
        OR COALESCE(reply.information_failed, queue.has_failed_information_reply) <> queue.has_failed_information_reply
      )
  )`
}

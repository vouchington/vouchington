CREATE FUNCTION fn_copyright_email_intake_awaiting_review(
  decision copyright_notice_email_intake_review_decisions,
  link_kind copyright_notice_email_intake_link_kinds,
  action copyright_notice_email_correspondence_review_actions
) RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE
RETURN decision IS NULL
  AND (link_kind <> 'thread' OR action IN ('admitted', 'rejected')) IS NOT TRUE;

CREATE TABLE copyright_notice_email_intake_queue_states (
  id uuid CONSTRAINT pk_copyright_email_intake_queue_states PRIMARY KEY
    CONSTRAINT fk_copyright_email_intake_queue_states__intake
      REFERENCES copyright_notice_email_intakes(id) ON DELETE CASCADE,
  received_at timestamptz NOT NULL,
  is_visible boolean NOT NULL,
  is_awaiting_review boolean NOT NULL,
  has_failed_rejection_reply boolean NOT NULL DEFAULT false,
  has_failed_information_reply boolean NOT NULL DEFAULT false
);
COMMENT ON TABLE copyright_notice_email_intake_queue_states IS
  'Staff email queue index projection. Source writers update their own facts in the same transaction. Intake retention removes the projection when it deletes the live intake.';
COMMENT ON COLUMN copyright_notice_email_intake_queue_states.id IS 'Live email intake owning this queue projection.';
COMMENT ON COLUMN copyright_notice_email_intake_queue_states.received_at IS 'Immutable receipt-order key copied from the live intake.';
COMMENT ON COLUMN copyright_notice_email_intake_queue_states.is_visible IS 'Evidence is available and the intake receipt is not erased.';
COMMENT ON COLUMN copyright_notice_email_intake_queue_states.is_awaiting_review IS 'The receipt is unreviewed and no notice link has a final disposition.';
COMMENT ON COLUMN copyright_notice_email_intake_queue_states.has_failed_rejection_reply IS 'The rejection delivery work item currently failed or bounced.';
COMMENT ON COLUMN copyright_notice_email_intake_queue_states.has_failed_information_reply IS 'The request for more information currently failed or bounced.';

-- Bootstrap backfill and the explain-analyze seed derive starting facts from the same relations.
-- This repeats the writers' eligibility logic and MUST match it: the writers in
-- staff-email-queue-writes.mts and the services that call them (approval, legal process,
-- correspondence review, delivery failure and bounce, receipt erasure, evidence unlink) own the
-- live projection. Change both together. Service tests assert the writers, never this function.
CREATE FUNCTION fn_copyright_email_intake_queue_facts(intake_ids uuid[])
RETURNS SETOF copyright_notice_email_intake_queue_states LANGUAGE sql STABLE AS $$
SELECT intake.id, intake.received_at, intake.raw_storage_object_id IS NOT NULL AND receipt.erased_at IS NULL,
  fn_copyright_email_intake_awaiting_review(receipt.review_decision, link.link_kind, link.correspondence_action),
  EXISTS (
    SELECT 1 FROM copyright_notice_delivery_work_items reply
    WHERE reply.copyright_notice_email_intake_receipt_id = intake.id
      AND reply.delivery_kind = 'email_intake_rejected' AND reply.state IN ('failed', 'bounced')
  ),
  EXISTS (
    SELECT 1 FROM copyright_notice_delivery_work_items reply
    WHERE reply.copyright_notice_email_intake_receipt_id = intake.id
      AND reply.delivery_kind = 'email_intake_needs_information' AND reply.state IN ('failed', 'bounced')
  )
FROM copyright_notice_email_intakes intake
JOIN copyright_notice_email_intake_receipts receipt ON receipt.id = intake.id
LEFT JOIN copyright_notice_email_intake_notice_links link ON link.copyright_notice_email_intake_id = intake.id
WHERE intake_ids IS NULL OR intake.id = ANY(intake_ids)
$$;

-- The fixed migration backfills existing live intakes once. A rolling deploy or rollback leaves
-- instances that do not maintain the projection, so the copyright action reconcile `email_queue`
-- stage re-derives it from this function on a schedule.
INSERT INTO copyright_notice_email_intake_queue_states (
  id, received_at, is_visible, is_awaiting_review, has_failed_rejection_reply, has_failed_information_reply
)
SELECT id, received_at, is_visible, is_awaiting_review, has_failed_rejection_reply, has_failed_information_reply
FROM fn_copyright_email_intake_queue_facts(NULL)
ON CONFLICT (id) DO NOTHING;

CREATE INDEX idx_copyright_notice_email_intake_queue_states__received_id
  ON copyright_notice_email_intake_queue_states (received_at, id)
  WHERE is_visible AND (is_awaiting_review OR has_failed_rejection_reply OR has_failed_information_reply);

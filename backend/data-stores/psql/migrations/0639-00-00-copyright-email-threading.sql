-- Link retained legal correspondence and lifecycle events to the consolidated inbound intake.

ALTER TABLE copyright_notice_correspondence_messages
  ADD CONSTRAINT fk_copyright_correspondence__email_intake
  FOREIGN KEY (copyright_notice_email_intake_id)
  REFERENCES copyright_notice_email_intakes(id) ON DELETE RESTRICT NOT VALID;
ALTER TABLE copyright_notice_correspondence_messages
  VALIDATE CONSTRAINT fk_copyright_correspondence__email_intake;

ALTER TABLE copyright_notice_email_intakes
  ADD CONSTRAINT fk_copyright_email_intake__correspondence_message
  FOREIGN KEY (correspondence_message_id) REFERENCES copyright_notice_correspondence_messages(id)
  ON DELETE RESTRICT NOT VALID;
ALTER TABLE copyright_notice_email_intakes
  VALIDATE CONSTRAINT fk_copyright_email_intake__correspondence_message;

ALTER TABLE copyright_notice_lifecycle_changes
  ADD CONSTRAINT fk_copyright_lifecycle_events__email_intake_notice
  FOREIGN KEY (copyright_notice_id, copyright_notice_email_intake_id)
  REFERENCES copyright_notice_email_intakes(copyright_notice_id, id) ON DELETE RESTRICT NOT VALID;
ALTER TABLE copyright_notice_lifecycle_changes
  VALIDATE CONSTRAINT fk_copyright_lifecycle_events__email_intake_notice;

CREATE FUNCTION fn_update_copyright_email_intake_case_link()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.copyright_notice_id IS NOT NULL AND NOT fn_copyright_case_purge_permitted(TG_TABLE_NAME) THEN
    RAISE EXCEPTION 'case email link is immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.copyright_notice_id IS NULL THEN RETURN NEW; END IF;

  -- lock-reason: prevents: linking an intake whose raw storage object is being claimed for deletion; writer: unlinked intake erasure and case purge claim copyright_notice_storage_objects FOR UPDATE.
  -- no-mistakes-disable-next-line postgres-lock-written-rows-only: Prevent linking an intake to a case while intake erasure or case purge claims its raw evidence object.
  PERFORM 1 FROM copyright_notice_storage_objects
  WHERE id = NEW.raw_storage_object_id AND NOT is_deletion_claimed FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'copyright evidence object deletion has started' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE copyright_notices SET last_legal_activity_at =
    GREATEST(last_legal_activity_at, clock_timestamp())
    WHERE id = NEW.copyright_notice_id;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trigger_copyright_email_intake_case_link_changed
  AFTER UPDATE OF copyright_notice_id ON copyright_notice_email_intakes
  FOR EACH ROW WHEN (OLD.copyright_notice_id IS DISTINCT FROM NEW.copyright_notice_id)
  EXECUTE FUNCTION fn_update_copyright_email_intake_case_link();

CREATE TABLE copyright_notice_email_correspondence_reviews (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  copyright_notice_email_intake_id uuid NOT NULL CONSTRAINT fk_copyright_notice_email_correspondence_reviews__intake REFERENCES copyright_notice_email_intakes(id) ON DELETE RESTRICT,
  copyright_notice_id uuid NOT NULL CONSTRAINT fk_copyright_notice_email_correspondence_reviews__notice REFERENCES copyright_notices(id) ON DELETE RESTRICT,
  copyright_notice_email_intake_recommendation_id uuid,
  action copyright_notice_email_correspondence_review_actions NOT NULL CHECK (action IN ('admitted', 'rejected')),
  kind copyright_notice_email_correspondence_review_kinds CHECK (kind IN ('supplement', 'appeal', 'counter_notice', 'withdrawal', 'court_or_ccb_hold', 'complaint')),
  copyright_notice_submission_id uuid CONSTRAINT fk_copyright_notice_email_correspondence_reviews__submission REFERENCES copyright_notice_submissions(id) ON DELETE RESTRICT,
  copyright_notice_correspondence_message_id uuid CONSTRAINT fk_copyright_notice_email_correspondenc_reviews__correspondence REFERENCES copyright_notice_correspondence_messages(id) ON DELETE RESTRICT,
  reviewed_at timestamptz NOT NULL,
  reviewed_by_id uuid NOT NULL CONSTRAINT fk_copyright_notice_email_correspondence_reviews__reviewed_by REFERENCES retained_user_identities(id) ON DELETE RESTRICT,
  rationale_ciphertext text,
  manual_fallback_reason_ciphertext text,
  created_at timestamptz GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,

  CHECK (kind IS NOT NULL),
  CHECK ((action = 'admitted') = (copyright_notice_submission_id IS NOT NULL AND copyright_notice_correspondence_message_id IS NOT NULL)),
  CONSTRAINT chk_copyrig_notice_email_correspo_reviews__rationale_ciphertext CHECK (rationale_ciphertext IS NULL OR char_length(rationale_ciphertext) BETWEEN 1 AND 65536),
  CONSTRAINT chk_copy_noti_emai_corr_revi__manual_fallback_reason_ciphertext CHECK (manual_fallback_reason_ciphertext IS NULL OR char_length(manual_fallback_reason_ciphertext) BETWEEN 1 AND 65536),
  CHECK ((copyright_notice_email_intake_recommendation_id IS NULL) = (manual_fallback_reason_ciphertext IS NOT NULL)),
  CONSTRAINT fk_copyright_email_corresp_reviews__recommendation_intake
    FOREIGN KEY (copyright_notice_email_intake_id, copyright_notice_email_intake_recommendation_id)
    REFERENCES copyright_notice_email_intake_recommendation_identities(copyright_notice_email_intake_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_copyright_notice_correspondence_messages__email_intake
  ON copyright_notice_correspondence_messages(copyright_notice_email_intake_id)
  WHERE copyright_notice_email_intake_id IS NOT NULL;
CREATE INDEX idx_copyright_notice_email_correspondence_reviews__notice
  ON copyright_notice_email_correspondence_reviews(copyright_notice_id, id);
CREATE INDEX idx_copyright_notice_email_correspondence_reviews__reviewer
  ON copyright_notice_email_correspondence_reviews(reviewed_by_id)
  WHERE reviewed_by_id IS NOT NULL;
CREATE INDEX idx_copyright_notice_email_corresponden_reviews__recommendation
  ON copyright_notice_email_correspondence_reviews(copyright_notice_email_intake_recommendation_id)
  WHERE copyright_notice_email_intake_recommendation_id IS NOT NULL;

CREATE TRIGGER trigger_copyright_email_correspondence_reviews_immutable
  BEFORE UPDATE OR DELETE ON copyright_notice_email_correspondence_reviews
  FOR EACH ROW EXECUTE FUNCTION fn_reject_copyright_immutable_with_actor_erasure('reviewed_by_id');
CREATE TRIGGER trigger_copyright_email_correspondence_reviews_require_actor
  BEFORE INSERT ON copyright_notice_email_correspondence_reviews
  FOR EACH ROW WHEN (NEW.action <> 'pending')
  EXECUTE FUNCTION fn_reject_copyright_human_actor('reviewed_by_id');

COMMENT ON TABLE copyright_notice_email_correspondence_reviews IS 'Append-only pending and moderator decisions for matched inbound copyright email; no decision is automatic.';
COMMENT ON COLUMN copyright_notice_email_correspondence_reviews.copyright_notice_email_intake_id IS 'Matched inbound email reviewed by staff.';
COMMENT ON COLUMN copyright_notice_email_correspondence_reviews.copyright_notice_id IS 'Copyright case to which the email was matched.';
COMMENT ON COLUMN copyright_notice_email_correspondence_reviews.copyright_notice_email_intake_recommendation_id IS 'Agent recommendation consulted by the moderator.';
COMMENT ON COLUMN copyright_notice_email_correspondence_reviews.action IS 'Pending, admitted, or rejected human-review outcome.';
COMMENT ON COLUMN copyright_notice_email_correspondence_reviews.kind IS 'Moderator-classified legal meaning of the email.';
COMMENT ON COLUMN copyright_notice_email_correspondence_reviews.copyright_notice_submission_id IS 'Immutable submission created when the email is admitted.';
COMMENT ON COLUMN copyright_notice_email_correspondence_reviews.copyright_notice_correspondence_message_id IS 'Private inbound correspondence created when admitted.';
COMMENT ON COLUMN copyright_notice_email_correspondence_reviews.reviewed_at IS 'Time a moderator made the terminal decision.';
COMMENT ON COLUMN copyright_notice_email_correspondence_reviews.reviewed_by_id IS 'Moderator who made the terminal decision.';
COMMENT ON COLUMN copyright_notice_email_correspondence_reviews.rationale_ciphertext IS 'Encrypted moderator rationale.';
COMMENT ON COLUMN copyright_notice_email_correspondence_reviews.manual_fallback_reason_ciphertext IS 'Encrypted reason staff proceeded without an agent recommendation.';
COMMENT ON COLUMN copyright_notice_correspondence_messages.copyright_notice_email_intake_id IS 'Immutable original email intake containing the raw MIME evidence for an inbound correspondence.';

CREATE INDEX idx_copyright_notice_email_correspondence_reviews__intake
  ON copyright_notice_email_correspondence_reviews (copyright_notice_email_intake_id)
  WHERE copyright_notice_email_intake_id IS NOT NULL;

CREATE INDEX idx_copyright_notice_email_correspondence_reviews__submission
  ON copyright_notice_email_correspondence_reviews (copyright_notice_submission_id)
  WHERE copyright_notice_submission_id IS NOT NULL;

CREATE INDEX idx_copyright_notice_email_correspondence_reviews__message
  ON copyright_notice_email_correspondence_reviews (copyright_notice_correspondence_message_id)
  WHERE copyright_notice_correspondence_message_id IS NOT NULL;

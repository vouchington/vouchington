-- Copyright-designated email is retained before any agent or moderation workflow runs.  It is
-- intentionally separate from a legal case because email cannot safely identify a target until a
-- moderator verifies the agent's extraction.

COMMENT ON TYPE copyright_email_receipt_preservation_kinds IS 'Legal bases for a temporary standalone copyright email receipt preservation hold.';

CREATE TABLE copyright_notice_email_intake_receipts (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  amazon_ses_message_id text NOT NULL UNIQUE CHECK (char_length(amazon_ses_message_id) BETWEEN 1 AND 512),
  raw_sha256 bytea NOT NULL CHECK (octet_length(raw_sha256) = 32),
  raw_storage_key_sha256 bytea NOT NULL CHECK (octet_length(raw_storage_key_sha256) = 32),
  raw_byte_size integer NOT NULL CHECK (raw_byte_size >= 0),
  erased_at timestamptz,
  review_decision copyright_notice_email_intake_review_decisions,
  review_retirement_check_at timestamptz NOT NULL DEFAULT '-infinity'::timestamptz,
  review_rationale_ciphertext text
    CHECK (char_length(review_rationale_ciphertext) BETWEEN 1 AND 1048576),
  reviewed_at timestamptz,
  reviewed_by_id uuid REFERENCES retained_user_identities(id) ON DELETE RESTRICT,
  created_at timestamptz GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  CONSTRAINT chk_copyright_email_intake_receipts__review_result CHECK (
    (review_decision IS NULL AND reviewed_at IS NULL AND reviewed_by_id IS NULL AND review_rationale_ciphertext IS NULL)
    OR (review_decision IS NOT NULL AND reviewed_at IS NOT NULL AND reviewed_by_id IS NOT NULL AND review_rationale_ciphertext IS NOT NULL))
);
COMMENT ON TABLE copyright_notice_email_intake_receipts IS 'Minimal SES replay identity retained after an unlinked private intake and its evidence are erased; this row never authorizes access to an intake.';
COMMENT ON COLUMN copyright_notice_email_intake_receipts.amazon_ses_message_id IS 'Stable opaque SES delivery identifier reserved against re-admission after erasure.';
COMMENT ON COLUMN copyright_notice_email_intake_receipts.raw_sha256 IS 'Digest of the original MIME used to reject a reused SES delivery identifier.';
COMMENT ON COLUMN copyright_notice_email_intake_receipts.raw_storage_key_sha256 IS 'Digest of the original object key used to reject changed replay evidence without keeping the key.';
COMMENT ON COLUMN copyright_notice_email_intake_receipts.raw_byte_size IS 'Original MIME size used to reject changed replay evidence.';
COMMENT ON COLUMN copyright_notice_email_intake_receipts.erased_at IS 'Time the private intake began operational erasure; the replay identity survives.';
COMMENT ON COLUMN copyright_notice_email_intake_receipts.review_rationale_ciphertext IS 'Final initial-review explanation encrypted under the global stored-secret key; erased after the finite standalone legal-record window.';
COMMENT ON COLUMN copyright_notice_email_intake_receipts.review_decision IS 'Final initial staff review result until the standalone legal-record window expires.';
COMMENT ON COLUMN copyright_notice_email_intake_receipts.reviewed_at IS 'Time of the final initial staff review.';
COMMENT ON COLUMN copyright_notice_email_intake_receipts.reviewed_by_id IS 'Retained identity of the staff member who made the final initial review.';
COMMENT ON COLUMN copyright_notice_email_intake_receipts.review_retirement_check_at IS 'Next bounded eligibility probe for a completed standalone review; a blocked receipt yields to later candidates.';
CREATE INDEX idx_cpyrght_ntc_eml_intk_rcpts__review_retirement ON copyright_notice_email_intake_receipts(review_retirement_check_at, reviewed_at, id)
  WHERE review_decision IS NOT NULL;

CREATE TABLE copyright_email_receipt_preservation_holds (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  copyright_notice_email_intake_receipt_id uuid NOT NULL REFERENCES copyright_notice_email_intake_receipts(id) ON DELETE RESTRICT,
  kind copyright_email_receipt_preservation_kinds NOT NULL,
  placed_by_id uuid NOT NULL REFERENCES retained_user_identities(id) ON DELETE RESTRICT,
  released_at timestamptz,
  released_by_id uuid REFERENCES retained_user_identities(id) ON DELETE RESTRICT,
  created_at timestamptz GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  CONSTRAINT chk_copyright_email_receipt_holds__release CHECK ((released_at IS NULL) = (released_by_id IS NULL))
);
COMMENT ON TABLE copyright_email_receipt_preservation_holds IS 'Staff preservation holds on a standalone copyright email receipt whose private intake is gone; deleted with the receipt final review facts when they expire.';
COMMENT ON COLUMN copyright_email_receipt_preservation_holds.copyright_notice_email_intake_receipt_id IS 'Retained receipt whose final review explanation the hold preserves.';
COMMENT ON COLUMN copyright_email_receipt_preservation_holds.kind IS 'Legal basis of the hold.';
COMMENT ON COLUMN copyright_email_receipt_preservation_holds.placed_by_id IS 'Retained staff identity that placed the hold; the placement time is the UUIDv7 id time.';
COMMENT ON COLUMN copyright_email_receipt_preservation_holds.released_at IS 'Time the hold was released, restarting the six-year legal-record clock; NULL while open.';
COMMENT ON COLUMN copyright_email_receipt_preservation_holds.released_by_id IS 'Retained staff identity that released the hold; set together with released_at.';
CREATE UNIQUE INDEX idx_cpyrght_eml_rcpt_prsrvtn_hlds__one_open ON copyright_email_receipt_preservation_holds(copyright_notice_email_intake_receipt_id) WHERE released_at IS NULL;
CREATE INDEX idx_cpyrght_eml_rcpt_prsrvtn_hlds__receipt_release ON copyright_email_receipt_preservation_holds(copyright_notice_email_intake_receipt_id, released_at DESC);
CREATE INDEX idx_cpyrght_eml_rcpt_prsrvtn_hlds__placed_by ON copyright_email_receipt_preservation_holds(placed_by_id);
CREATE INDEX idx_cpyrght_eml_rcpt_prsrvtn_hlds__released_by ON copyright_email_receipt_preservation_holds(released_by_id) WHERE released_by_id IS NOT NULL;

CREATE FUNCTION fn_copyright_receipt_review_retirement_eligible(receipt_id uuid)
RETURNS boolean LANGUAGE plpgsql STABLE AS $$
BEGIN
  RETURN EXISTS (SELECT 1 FROM copyright_notice_email_intake_receipts receipt
    WHERE receipt.id = receipt_id AND receipt.review_decision IS NOT NULL
      AND receipt.reviewed_at IS NOT NULL
      AND receipt.erased_at IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM copyright_email_receipt_preservation_holds hold
        WHERE hold.copyright_notice_email_intake_receipt_id = receipt.id AND hold.released_at IS NULL)
      AND GREATEST(receipt.created_at, receipt.reviewed_at,
        (SELECT max(hold.released_at) FROM copyright_email_receipt_preservation_holds hold
         WHERE hold.copyright_notice_email_intake_receipt_id = receipt.id),
        (SELECT max(GREATEST(delivery.created_at, delivery.sent_at, delivery.bounced_at))
         FROM copyright_notice_delivery_work_items delivery
         WHERE delivery.copyright_notice_email_intake_receipt_id = receipt.id))
        <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC' - make_interval(years => 6)) AT TIME ZONE 'UTC'
      AND NOT EXISTS (SELECT 1 FROM copyright_notice_email_intakes intake WHERE intake.id = receipt.id)
      AND NOT EXISTS (SELECT 1 FROM copyright_notice_email_intake_notice_links link
        WHERE link.copyright_notice_email_intake_receipt_id = receipt.id)
      AND NOT EXISTS (SELECT 1 FROM copyright_notice_email_intake_reviews review
        WHERE review.copyright_notice_email_intake_receipt_id = receipt.id
          AND review.promoted_copyright_notice_id IS NOT NULL)
      AND NOT EXISTS (SELECT 1 FROM copyright_notice_correspondence_messages correspondence
        WHERE correspondence.copyright_notice_email_intake_receipt_id = receipt.id)
      AND NOT EXISTS (SELECT 1 FROM copyright_decision_rationales rationale
        WHERE rationale.copyright_notice_email_intake_receipt_id = receipt.id)
      AND NOT EXISTS (SELECT 1 FROM copyright_notice_delivery_work_items delivery
        WHERE delivery.copyright_notice_email_intake_receipt_id = receipt.id
          AND delivery.state IN ('pending', 'claimed')));
END;
$$;
COMMENT ON FUNCTION fn_copyright_receipt_review_retirement_eligible IS 'Six-calendar-year standalone review eligibility after private intake deletion, with live links, delivery and preservation checked.';

CREATE FUNCTION fn_copyright_receipt_review_retirement_allowed(
  old_row copyright_notice_email_intake_receipts,
  new_row copyright_notice_email_intake_receipts
) RETURNS boolean LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF current_setting('app.copyright_receipt_review_retirement', true) IS DISTINCT FROM 'on'
    OR old_row.review_decision IS NULL OR old_row.reviewed_at IS NULL
    OR NOT fn_copyright_receipt_review_retirement_eligible(old_row.id)
    THEN RETURN false; END IF;
  RETURN new_row.review_decision IS NULL AND new_row.reviewed_at IS NULL
    AND new_row.reviewed_by_id IS NULL AND new_row.review_rationale_ciphertext IS NULL
    AND new_row.review_retirement_check_at = '-infinity'::timestamptz
    AND (to_jsonb(old_row) - ARRAY['review_decision', 'reviewed_at', 'reviewed_by_id',
      'review_rationale_ciphertext', 'review_retirement_check_at']) =
      (to_jsonb(new_row) - ARRAY['review_decision', 'reviewed_at', 'reviewed_by_id',
      'review_rationale_ciphertext', 'review_retirement_check_at']);
END;
$$;
COMMENT ON FUNCTION fn_copyright_receipt_review_retirement_allowed IS 'Narrow six-year retirement gate for unlinked final receipt review facts after private evidence erasure and preservation checks.';

CREATE FUNCTION fn_reject_copyright_email_receipt_current_review()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'copyright email replay receipt is retained' USING ERRCODE = 'check_violation';
  END IF;
  IF fn_copyright_retention_erasure_permitted(TG_TABLE_NAME, to_jsonb(OLD), to_jsonb(NEW)) THEN
    RETURN NEW;
  END IF;
  IF fn_copyright_receipt_review_retirement_allowed(OLD, NEW) THEN RETURN NEW; END IF;
  IF current_setting('app.copyright_receipt_review_retirement', true) = 'on'
    AND OLD.review_decision IS NOT NULL
    AND NEW.review_retirement_check_at > OLD.review_retirement_check_at
    AND (to_jsonb(OLD) - 'review_retirement_check_at') =
        (to_jsonb(NEW) - 'review_retirement_check_at') THEN RETURN NEW; END IF;
  IF (to_jsonb(OLD) - ARRAY['review_decision', 'reviewed_at', 'reviewed_by_id', 'review_rationale_ciphertext', 'erased_at'])
      IS DISTINCT FROM
     (to_jsonb(NEW) - ARRAY['review_decision', 'reviewed_at', 'reviewed_by_id', 'review_rationale_ciphertext', 'erased_at'])
    OR (OLD.erased_at IS NOT NULL AND NEW.erased_at IS DISTINCT FROM OLD.erased_at)
    OR (OLD.review_decision IS NOT NULL AND ROW(NEW.review_decision, NEW.reviewed_at, NEW.reviewed_by_id, NEW.review_rationale_ciphertext)
      IS DISTINCT FROM ROW(OLD.review_decision, OLD.reviewed_at, OLD.reviewed_by_id, OLD.review_rationale_ciphertext))
    OR (OLD.review_decision IS NULL AND NEW.review_decision IS NOT NULL AND OLD.erased_at IS NOT NULL) THEN
    RAISE EXCEPTION 'copyright email receipt identity and completed review are immutable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trigger_copyright_email_receipts_current_review
  BEFORE UPDATE OR DELETE ON copyright_notice_email_intake_receipts
  FOR EACH ROW EXECUTE FUNCTION fn_reject_copyright_email_receipt_current_review();

CREATE FUNCTION fn_reject_copyright_email_receipt_hold_mutation()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF current_setting('app.copyright_receipt_review_retirement', true) = 'on'
      AND fn_copyright_receipt_review_retirement_eligible(OLD.copyright_notice_email_intake_receipt_id) THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'copyright email receipt preservation holds are retained until the receipt review retires' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.released_at IS NOT NULL OR NEW.released_at IS NULL
    OR (to_jsonb(OLD) - ARRAY['released_at', 'released_by_id']) IS DISTINCT FROM
       (to_jsonb(NEW) - ARRAY['released_at', 'released_by_id']) THEN
    RAISE EXCEPTION 'copyright email receipt preservation holds change only by a single release' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trigger_copyright_email_receipt_holds_reject_mutation
  BEFORE UPDATE OR DELETE ON copyright_email_receipt_preservation_holds
  FOR EACH ROW EXECUTE FUNCTION fn_reject_copyright_email_receipt_hold_mutation();

CREATE TABLE copyright_notice_email_intake_recommendation_identities (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  copyright_notice_email_intake_receipt_id uuid NOT NULL REFERENCES copyright_notice_email_intake_receipts(id) ON DELETE RESTRICT,
  input_sha256 bytea NOT NULL CHECK (octet_length(input_sha256) = 32),
  prompt_version text NOT NULL CHECK (char_length(prompt_version) BETWEEN 1 AND 100),
  created_at timestamptz GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  CONSTRAINT uq_copyright_email_recommendation_identities__receipt_id UNIQUE (copyright_notice_email_intake_receipt_id, id),
  CONSTRAINT uq_copyright_email_recommendation_identities__dedup UNIQUE (copyright_notice_email_intake_receipt_id, input_sha256, prompt_version)
);
COMMENT ON TABLE copyright_notice_email_intake_recommendation_identities IS 'Minimal durable recommendation identity for exact replay and reviewed provenance; no advisory output or authorization.';
COMMENT ON COLUMN copyright_notice_email_intake_recommendation_identities.copyright_notice_email_intake_receipt_id IS 'Receipt whose agent input yielded this recommendation identity.';
COMMENT ON COLUMN copyright_notice_email_intake_recommendation_identities.input_sha256 IS 'Input digest used only for exact recommendation replay.';
COMMENT ON COLUMN copyright_notice_email_intake_recommendation_identities.prompt_version IS 'Prompt version used only for exact recommendation replay.';

CREATE TABLE copyright_notice_email_intakes (
  id uuid PRIMARY KEY REFERENCES copyright_notice_email_intake_receipts(id) ON DELETE RESTRICT,
  amazon_ses_message_id text NOT NULL UNIQUE CHECK (char_length(amazon_ses_message_id) BETWEEN 1 AND 512),
  received_at timestamptz NOT NULL,
  raw_storage_object_id uuid,
  raw_sha256 bytea NOT NULL CHECK (octet_length(raw_sha256) = 32),
  raw_media_type_id bigint NOT NULL REFERENCES media_types(id) ON DELETE RESTRICT,
  raw_byte_size integer NOT NULL CHECK (raw_byte_size >= 0),
  current_recommendation_identity_id uuid,
  current_recommendation_output_ciphertext text CHECK (char_length(current_recommendation_output_ciphertext) BETWEEN 1 AND 1048576),
  recommendation_completed_at timestamptz,
  spf_verdict email_security_verdicts NOT NULL CHECK (spf_verdict IN ('pass', 'fail', 'gray', 'processing_failed', 'unknown')),
  dkim_verdict email_security_verdicts NOT NULL CHECK (dkim_verdict IN ('pass', 'fail', 'gray', 'processing_failed', 'unknown')),
  dmarc_verdict email_security_verdicts NOT NULL CHECK (dmarc_verdict IN ('pass', 'fail', 'gray', 'processing_failed', 'unknown')),
  spam_verdict email_security_verdicts NOT NULL CHECK (spam_verdict IN ('pass', 'fail', 'gray', 'processing_failed', 'unknown')),
  virus_verdict email_security_verdicts NOT NULL CHECK (virus_verdict IN ('pass', 'fail', 'gray', 'processing_failed', 'unknown')),
  created_at timestamptz GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  CONSTRAINT fk_copyright_email_intakes__current_recommendation_identity
    FOREIGN KEY (id, current_recommendation_identity_id)
    REFERENCES copyright_notice_email_intake_recommendation_identities(copyright_notice_email_intake_receipt_id, id) ON DELETE RESTRICT,
  CONSTRAINT chk_copyright_email_intakes__current_recommendation CHECK (
    (current_recommendation_identity_id IS NULL AND current_recommendation_output_ciphertext IS NULL AND recommendation_completed_at IS NULL)
    OR (current_recommendation_identity_id IS NOT NULL AND recommendation_completed_at IS NOT NULL)));
ALTER TABLE copyright_notice_email_intakes
  ADD CONSTRAINT fk_copyright_notice_email_intakes__raw_storage_object
  FOREIGN KEY (raw_storage_object_id) REFERENCES copyright_notice_storage_objects(id)
  ON DELETE RESTRICT NOT VALID;
ALTER TABLE copyright_notice_email_intakes
  VALIDATE CONSTRAINT fk_copyright_notice_email_intakes__raw_storage_object;

ALTER TABLE copyright_notice_lifecycle_changes
  ADD CONSTRAINT copyright_lifecycle_event_email_intake_fk
  FOREIGN KEY (copyright_notice_email_intake_receipt_id)
  REFERENCES copyright_notice_email_intake_receipts(id) ON DELETE RESTRICT NOT VALID;
ALTER TABLE copyright_notice_lifecycle_changes
  VALIDATE CONSTRAINT copyright_lifecycle_event_email_intake_fk;

CREATE TABLE copyright_notice_email_intake_parses (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  copyright_notice_email_intake_id uuid NOT NULL CONSTRAINT uq_copyright_notice_email_intake_parses__intake_id UNIQUE CONSTRAINT fk_copyright_notice_email_intake_parses__intake REFERENCES copyright_notice_email_intakes(id) ON DELETE RESTRICT,
  status copyright_notice_email_intake_parse_statuses NOT NULL CHECK (status IN ('succeeded', 'failed')),
  sender_email_ciphertext text CONSTRAINT chk_copyrig_notice_email_intake_parses__sender_email_ciphertext CHECK (char_length(sender_email_ciphertext) BETWEEN 1 AND 1048576),
  sender_name_ciphertext text,
  subject_ciphertext text CHECK (char_length(subject_ciphertext) BETWEEN 1 AND 4194304),
  body_ciphertext text CHECK (char_length(body_ciphertext) BETWEEN 1 AND 4194304),
  message_id_ciphertext text CONSTRAINT chk_copyright_notice_email_intake_parses__message_id_ciphertext CHECK (char_length(message_id_ciphertext) BETWEEN 1 AND 1048576),
  reply_references_ciphertext text CONSTRAINT chk_copyr_notic_email_intak_parses__reply_references_ciphertext CHECK (char_length(reply_references_ciphertext) BETWEEN 1 AND 1048576),
  error_ciphertext text CHECK (char_length(error_ciphertext) BETWEEN 1 AND 1048576),
  created_at timestamptz GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,

  CHECK (
    (status = 'succeeded' AND sender_email_ciphertext IS NOT NULL AND subject_ciphertext IS NOT NULL AND body_ciphertext IS NOT NULL AND error_ciphertext IS NULL)
    OR
    (status = 'failed' AND sender_email_ciphertext IS NULL AND sender_name_ciphertext IS NULL AND subject_ciphertext IS NULL AND body_ciphertext IS NULL AND message_id_ciphertext IS NULL AND reply_references_ciphertext IS NULL AND error_ciphertext IS NOT NULL)
  )
);

CREATE TABLE copyright_notice_email_intake_attachments (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  copyright_notice_email_intake_id uuid NOT NULL CONSTRAINT fk_copyright_notice_email_intake_attachments__intake REFERENCES copyright_notice_email_intakes(id) ON DELETE RESTRICT,
  ordinal integer NOT NULL CHECK (ordinal >= 0),
  filename_ciphertext text CONSTRAINT chk_copyrigh_notice_email_intake_attachmen__filename_ciphertext CHECK (char_length(filename_ciphertext) BETWEEN 1 AND 16384),
  content_id_ciphertext text CONSTRAINT chk_copyrig_notice_email_intake_attachme__content_id_ciphertext CHECK (char_length(content_id_ciphertext) BETWEEN 1 AND 16384),
  media_type_id bigint NOT NULL REFERENCES media_types(id) ON DELETE RESTRICT,
  byte_size integer NOT NULL CHECK (byte_size >= 0),
  sha256 bytea NOT NULL CHECK (octet_length(sha256) = 32),
  created_at timestamptz GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,

  CONSTRAINT uq_copyright_notice_email_intake_attachment__intake_id__ordinal UNIQUE (copyright_notice_email_intake_id, ordinal)
);

CREATE TABLE copyright_notice_email_intake_recommendations (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  copyright_notice_email_intake_id uuid NOT NULL CONSTRAINT fk_copyright_email_recommendations__live_intake REFERENCES copyright_notice_email_intakes(id) ON DELETE RESTRICT,
  input_sha256 bytea NOT NULL CONSTRAINT chk_copyright_notice_email_intake_recommendations__input_sha256 CHECK (octet_length(input_sha256) = 32),
  prompt_version text NOT NULL CONSTRAINT chk_copyright_notice_email_intake_recommendatio__prompt_version CHECK (char_length(prompt_version) BETWEEN 1 AND 100),
  model text NOT NULL CHECK (char_length(model) BETWEEN 1 AND 255),
  structured_output_ciphertext text NOT NULL CONSTRAINT chk_copyr_notic_email_intak_recom__structured_output_ciphertext CHECK (char_length(structured_output_ciphertext) BETWEEN 1 AND 1048576),
  created_at timestamptz GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,

  CONSTRAINT fk_copyright_email_recommendations__identity
    FOREIGN KEY (copyright_notice_email_intake_id, id)
    REFERENCES copyright_notice_email_intake_recommendation_identities(copyright_notice_email_intake_receipt_id, id) ON DELETE RESTRICT,
  CONSTRAINT uq_copyright_notice_email_intake_recommendations__intake_id__id UNIQUE (copyright_notice_email_intake_id, id)
) PARTITION BY RANGE (id);

CREATE TABLE copyright_notice_email_reviewed_recommendations (
  copyright_notice_email_intake_receipt_id uuid PRIMARY KEY REFERENCES copyright_notice_email_intake_receipts(id) ON DELETE RESTRICT,
  copyright_notice_email_intake_recommendation_id uuid NOT NULL,
  structured_output_ciphertext text NOT NULL CHECK (char_length(structured_output_ciphertext) BETWEEN 1 AND 1048576),
  CONSTRAINT fk_copyright_email_reviewed_recommendations__identity
    FOREIGN KEY (copyright_notice_email_intake_receipt_id, copyright_notice_email_intake_recommendation_id)
    REFERENCES copyright_notice_email_intake_recommendation_identities(copyright_notice_email_intake_receipt_id, id) ON DELETE RESTRICT
);
COMMENT ON TABLE copyright_notice_email_reviewed_recommendations IS 'Exact encrypted AI output selected in the intake or correspondence review, retained with that legal decision until receipt review retirement or case purge.';
COMMENT ON COLUMN copyright_notice_email_reviewed_recommendations.copyright_notice_email_intake_receipt_id IS 'The retained identity of the intake whose one final review selected this advisory output.';
COMMENT ON COLUMN copyright_notice_email_reviewed_recommendations.copyright_notice_email_intake_recommendation_id IS 'Identity of the exact AI recommendation the reviewer relied on.';
COMMENT ON COLUMN copyright_notice_email_reviewed_recommendations.structured_output_ciphertext IS 'Original encrypted advisory output copied at review without decryption or re-encryption.';

CREATE FUNCTION fn_reject_copyright_email_reviewed_recommendation_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF fn_copyright_case_purge_permitted(TG_TABLE_NAME) AND EXISTS (
      SELECT 1 FROM copyright_notice_email_intake_notice_links link
      WHERE link.copyright_notice_email_intake_receipt_id = OLD.copyright_notice_email_intake_receipt_id
        AND link.copyright_notice_id = NULLIF(current_setting('app.copyright_case_purge_notice_id', true), '')::uuid
    ) THEN RETURN OLD; END IF;
    IF current_setting('app.copyright_receipt_review_retirement', true) = 'on'
      AND fn_copyright_receipt_review_retirement_eligible(OLD.copyright_notice_email_intake_receipt_id)
    THEN RETURN OLD; END IF;
  END IF;
  RAISE EXCEPTION 'copyright reviewed recommendation is retained with its legal review' USING ERRCODE = 'check_violation';
END;
$$;
CREATE TRIGGER trigger_copyright_email_reviewed_recommendation_immutable
  BEFORE UPDATE OR DELETE ON copyright_notice_email_reviewed_recommendations
  FOR EACH ROW EXECUTE FUNCTION fn_reject_copyright_email_reviewed_recommendation_mutation();

COMMENT ON TYPE copyright_notice_ai_run_statuses IS 'Outcome of an admitted copyright AI run: active until success, definitive failure, or expiry.';

CREATE TABLE copyright_notice_email_intake_recommendation_runs (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  copyright_notice_email_intake_receipt_id uuid NOT NULL CONSTRAINT fk_copyright_email_recommendation_runs__intake_receipt REFERENCES copyright_notice_email_intake_receipts(id) ON DELETE RESTRICT,
  copyright_notice_email_intake_recommendation_id uuid,
  completed_at timestamptz,
  failed_at timestamptz,
  expired_at timestamptz,
  status copyright_notice_ai_run_statuses GENERATED ALWAYS AS (
    CASE WHEN completed_at IS NOT NULL THEN 'succeeded'::copyright_notice_ai_run_statuses
         WHEN failed_at IS NOT NULL THEN 'failed'::copyright_notice_ai_run_statuses
         WHEN expired_at IS NOT NULL THEN 'expired'::copyright_notice_ai_run_statuses
         ELSE 'active'::copyright_notice_ai_run_statuses END
  ) STORED,
  created_at timestamptz GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  CONSTRAINT fk_copyright_email_recommendation_runs__recommendation FOREIGN KEY (copyright_notice_email_intake_receipt_id, copyright_notice_email_intake_recommendation_id)
    REFERENCES copyright_notice_email_intake_recommendation_identities(copyright_notice_email_intake_receipt_id, id) ON DELETE RESTRICT,
  CHECK ((completed_at IS NULL) = (copyright_notice_email_intake_recommendation_id IS NULL)),
  CHECK (num_nonnulls(completed_at, failed_at, expired_at) <= 1)
);
CREATE UNIQUE INDEX uq_copyright_notice_email_intake_recommendation_runs__active ON copyright_notice_email_intake_recommendation_runs(copyright_notice_email_intake_receipt_id)
  WHERE completed_at IS NULL AND failed_at IS NULL AND expired_at IS NULL;
CREATE INDEX idx_copyright_notice_email_intake_recommend_runs__active_id ON copyright_notice_email_intake_recommendation_runs(id)
  WHERE status = 'active';
CREATE INDEX idx_copyright_notice_email_intake_recommendation_runs__receipt ON copyright_notice_email_intake_recommendation_runs(copyright_notice_email_intake_receipt_id, id DESC);
CREATE INDEX idx_copyright_notice_email_intake_recommendation_runs__result ON copyright_notice_email_intake_recommendation_runs(copyright_notice_email_intake_recommendation_id) WHERE copyright_notice_email_intake_recommendation_id IS NOT NULL;
COMMENT ON TABLE copyright_notice_email_intake_recommendation_runs IS 'Per-attempt AI email-intake recommendation runs; the immutable recommendation stays success-only evidence and terminal runs expire under bounded operational retention.';
COMMENT ON COLUMN copyright_notice_email_intake_recommendation_runs.id IS 'UUIDv7 identity of this admitted run, returned to callers so clients can follow exactly this run.';
COMMENT ON COLUMN copyright_notice_email_intake_recommendation_runs.copyright_notice_email_intake_receipt_id IS 'Retained intake receipt this run evaluates; at most one run per receipt is active.';
COMMENT ON COLUMN copyright_notice_email_intake_recommendation_runs.copyright_notice_email_intake_recommendation_id IS 'Immutable result written by the transaction that completed this run; null until success.';
COMMENT ON COLUMN copyright_notice_email_intake_recommendation_runs.completed_at IS 'Committed with the immutable result; success wins over any delayed failure observation.';
COMMENT ON COLUMN copyright_notice_email_intake_recommendation_runs.failed_at IS 'Definitive terminal worker failure, excluding retries and provider deferrals.';
COMMENT ON COLUMN copyright_notice_email_intake_recommendation_runs.expired_at IS 'Worker finished without a result because the input no longer applies.';
COMMENT ON COLUMN copyright_notice_email_intake_recommendation_runs.status IS 'Outcome derived from the lifecycle timestamps; active until one is set.';
COMMENT ON COLUMN copyright_notice_email_intake_recommendation_runs.created_at IS 'Admission time derived from the UUIDv7 identity.';

CREATE TABLE copyright_notice_email_intake_reviews (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  copyright_notice_email_intake_receipt_id uuid NOT NULL CONSTRAINT fk_copyright_notice_email_intake_reviews__intake_receipt REFERENCES copyright_notice_email_intake_receipts(id) ON DELETE RESTRICT,
  copyright_notice_email_intake_recommendation_id uuid,
  reviewed_at timestamptz NOT NULL,
  reviewed_by_id uuid REFERENCES retained_user_identities(id) ON DELETE RESTRICT,
  decision copyright_notice_email_intake_review_decisions NOT NULL CHECK (decision IN ('approved', 'rejected', 'legal_process')),
  rationale_ciphertext text NOT NULL CONSTRAINT chk_copyright_notice_email_intake_reviews__rationale_ciphertext CHECK (char_length(rationale_ciphertext) BETWEEN 1 AND 1048576),
  promoted_copyright_notice_id uuid CONSTRAINT fk_copyri_notice_email_intake_review__promoted_copyright_notice REFERENCES copyright_notices(id) ON DELETE RESTRICT,
  created_at timestamptz GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,

  CHECK ((decision = 'approved') = (promoted_copyright_notice_id IS NOT NULL)),
  CONSTRAINT fk_copyright_email_reviews__recommendation_intake
    FOREIGN KEY (copyright_notice_email_intake_receipt_id, copyright_notice_email_intake_recommendation_id)
    REFERENCES copyright_notice_email_intake_recommendation_identities(copyright_notice_email_intake_receipt_id, id) ON DELETE RESTRICT
) PARTITION BY RANGE (id);

CREATE INDEX idx_copyright_notice_email_intake_attachments__intake ON copyright_notice_email_intake_attachments(copyright_notice_email_intake_id, id);
CREATE INDEX idx_copyright_notice_email_intake_recommendations__intake ON copyright_notice_email_intake_recommendations(copyright_notice_email_intake_id, id DESC);
CREATE INDEX idx_copyright_notice_email_intake_reviews__intake ON copyright_notice_email_intake_reviews(copyright_notice_email_intake_receipt_id, id DESC);
CREATE INDEX idx_copyright_notice_email_intake_reviews__promoted_notice
  ON copyright_notice_email_intake_reviews(promoted_copyright_notice_id, id)
  WHERE promoted_copyright_notice_id IS NOT NULL;
CREATE INDEX idx_copyright_notice_email_intake_reviews__reviewer ON copyright_notice_email_intake_reviews(reviewed_by_id, id DESC);
CREATE INDEX idx_copyright_notice_email_intake_reviews__recommendation ON copyright_notice_email_intake_reviews(copyright_notice_email_intake_recommendation_id) WHERE copyright_notice_email_intake_recommendation_id IS NOT NULL;

-- Source admission uses a statement snapshot. Live foreign keys govern physical cleanup;
-- retained receipt references alone never authorize processing.
CREATE FUNCTION fn_copyright_email_has_live_source(intake_id uuid)
RETURNS boolean LANGUAGE SQL STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM copyright_notice_email_intakes intake
    JOIN copyright_notice_email_intake_receipts receipt ON receipt.id = intake.id
    WHERE intake.id = intake_id AND intake.raw_storage_object_id IS NOT NULL
      AND receipt.erased_at IS NULL
  )
$$;

CREATE FUNCTION fn_reject_copyright_email_intake_current_recommendation()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF current_setting('app.copyright_operational_retention', true) = 'on' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'copyright email intake deletion requires operational retention' USING ERRCODE = 'check_violation';
  END IF;
  IF fn_copyright_case_purge_permitted(TG_TABLE_NAME)
    AND (to_jsonb(OLD) - ARRAY['current_recommendation_identity_id',
      'current_recommendation_output_ciphertext', 'recommendation_completed_at'])
      IS NOT DISTINCT FROM
      (to_jsonb(NEW) - ARRAY['current_recommendation_identity_id',
        'current_recommendation_output_ciphertext', 'recommendation_completed_at'])
    AND NEW.current_recommendation_identity_id IS NULL
    AND NEW.current_recommendation_output_ciphertext IS NULL
    AND NEW.recommendation_completed_at IS NULL
    AND EXISTS (SELECT 1 FROM copyright_notice_email_intake_notice_links link
      WHERE link.copyright_notice_email_intake_receipt_id = OLD.id
        AND link.copyright_notice_id = NULLIF(
          current_setting('app.copyright_case_purge_notice_id', true), '')::uuid)
  THEN RETURN NEW; END IF;
  IF fn_copyright_retention_erasure_permitted(TG_TABLE_NAME, to_jsonb(OLD), to_jsonb(NEW)) THEN
    RETURN NEW;
  END IF;
  IF (to_jsonb(OLD) - ARRAY['current_recommendation_identity_id', 'current_recommendation_output_ciphertext', 'recommendation_completed_at'])
    IS DISTINCT FROM
    (to_jsonb(NEW) - ARRAY['current_recommendation_identity_id', 'current_recommendation_output_ciphertext', 'recommendation_completed_at'])
    OR NEW.current_recommendation_identity_id IS NULL
    OR NEW.current_recommendation_output_ciphertext IS NULL
    OR NEW.recommendation_completed_at IS NULL
    OR NEW.recommendation_completed_at < COALESCE(OLD.recommendation_completed_at, '-infinity'::timestamptz) THEN
    RAISE EXCEPTION 'copyright email intake current recommendation is the only mutable live result' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT fn_copyright_email_has_live_source(NEW.id) THEN
    RAISE EXCEPTION 'erased copyright email intake cannot accept a recommendation' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trigger_copyright_email_intakes_current_result BEFORE UPDATE OR DELETE
  ON copyright_notice_email_intakes FOR EACH ROW
  EXECUTE FUNCTION fn_reject_copyright_email_intake_current_recommendation();
CREATE TRIGGER trigger_copyright_email_intakes_require_storage_object BEFORE INSERT OR UPDATE ON copyright_notice_email_intakes FOR EACH ROW EXECUTE FUNCTION fn_reject_copyright_missing_storage_object('raw_storage_object_id');
CREATE TRIGGER trigger_copyright_email_intakes_claimed_object_delete
  BEFORE DELETE ON copyright_notice_email_intakes FOR EACH ROW
  EXECUTE FUNCTION fn_reject_copyright_claimed_storage_reference_delete('raw_storage_object_id');
CREATE TRIGGER trigger_copyright_email_intake_object_reference_generation
  AFTER INSERT OR UPDATE OF raw_storage_object_id OR DELETE ON copyright_notice_email_intakes
  FOR EACH ROW EXECUTE FUNCTION fn_update_copyright_storage_reference_generation('raw_storage_object_id');
CREATE TRIGGER trigger_copyright_email_parses_immutable BEFORE UPDATE OR DELETE ON copyright_notice_email_intake_parses FOR EACH ROW EXECUTE FUNCTION fn_reject_copyright_notice_immutable_evidence();
CREATE TRIGGER trigger_copyright_email_attachments_immutable BEFORE UPDATE OR DELETE ON copyright_notice_email_intake_attachments FOR EACH ROW EXECUTE FUNCTION fn_reject_copyright_notice_immutable_evidence();
CREATE TRIGGER trigger_copyright_email_recommendations_immutable BEFORE UPDATE OR DELETE ON copyright_notice_email_intake_recommendations FOR EACH ROW EXECUTE FUNCTION fn_reject_copyright_notice_immutable_evidence();
CREATE TRIGGER trigger_copyright_email_reviews_immutable BEFORE UPDATE OR DELETE ON copyright_notice_email_intake_reviews FOR EACH ROW EXECUTE FUNCTION fn_reject_copyright_immutable_with_actor_erasure('reviewed_by_id');
CREATE TRIGGER trigger_copyright_email_reviews_require_actor BEFORE INSERT ON copyright_notice_email_intake_reviews FOR EACH ROW EXECUTE FUNCTION fn_reject_copyright_human_actor('reviewed_by_id');

COMMENT ON TABLE copyright_notice_email_intakes IS 'Immutable, private records for email sent to the designated copyright inbox before a moderator validates it into a legal case.';
COMMENT ON COLUMN copyright_notice_email_intakes.raw_storage_object_id IS 'Registry identity of the immutable original RFC 5322 object; cleared only by retention erasure after the object is no longer shared.';
COMMENT ON TABLE copyright_notice_email_intake_attachments IS 'Private parsed attachment metadata; attachment bytes remain preserved inside the original MIME object until a moderator admits them as case evidence.';
COMMENT ON TABLE copyright_notice_email_intake_recommendations IS 'Immutable operational agent output owned by a live intake. Staff review retains the selected ciphertext separately as legal evidence.';
COMMENT ON TABLE copyright_notice_email_intake_reviews IS 'Append-only staff decision on an email intake: approval into a case, rejection, or closure as legal process with no reply. This row is the audit record of the decision. A moderator must review before an email can create or affect a copyright case.
Retention window: 72 calendar months. Only whole monthly partitions past that minimum retire, and never while an open legal preservation hold covers an account party to the case (claimant, submitter, repeat-infringer incident account, or post author of a target placement).
Retention owner: cleanupPartitions (monthly partition retirement), copyright history';
COMMENT ON COLUMN copyright_notice_email_intakes.amazon_ses_message_id IS 'Stable SES delivery identifier used for replay-safe admission.';
COMMENT ON COLUMN copyright_notice_email_intakes.received_at IS 'Timestamp assigned by the inbound email delivery.';
COMMENT ON COLUMN copyright_notice_email_intakes.raw_sha256 IS 'SHA-256 digest of the preserved original RFC 5322 message.';
COMMENT ON COLUMN copyright_notice_email_intakes.raw_media_type_id IS 'Media type of the preserved original message.';
COMMENT ON COLUMN copyright_notice_email_intakes.raw_byte_size IS 'Byte size of the preserved original message.';
COMMENT ON COLUMN copyright_notice_email_intakes.spf_verdict IS 'SES SPF verdict from the amazonses.com Authentication-Results header SES added at receipt; unknown when SES reported none. Advisory risk signal only.';
COMMENT ON COLUMN copyright_notice_email_intakes.dkim_verdict IS 'SES DKIM verdict from the amazonses.com Authentication-Results header; pass means a DKIM signature validated, not that the signing domain aligns with the From domain. unknown when SES reported none. Advisory risk signal only.';
COMMENT ON COLUMN copyright_notice_email_intakes.dmarc_verdict IS 'SES DMARC verdict from the amazonses.com Authentication-Results header; unknown when SES reported none. Advisory risk signal only.';
COMMENT ON COLUMN copyright_notice_email_intakes.spam_verdict IS 'SES spam verdict from the X-SES-Spam-Verdict header SES added at receipt; unknown when SES reported none. Advisory risk signal only.';
COMMENT ON COLUMN copyright_notice_email_intakes.virus_verdict IS 'SES malware verdict from the X-SES-Virus-Verdict header SES added at receipt; unknown when SES reported none. Only pass permits staff to download the original message; every other verdict quarantines it.';
COMMENT ON TABLE copyright_notice_email_intake_parses IS 'Append-only bounded MIME parse result. Failed parsing remains a staff-visible legal intake with the immutable original attached.';
COMMENT ON COLUMN copyright_notice_email_intake_parses.copyright_notice_email_intake_id IS 'Immutable email evidence record parsed by this result.';
COMMENT ON COLUMN copyright_notice_email_intake_parses.status IS 'Whether bounded MIME parsing succeeded or failed.';
COMMENT ON COLUMN copyright_notice_email_intake_parses.sender_email_ciphertext IS 'Encrypted sender email address; never exposed in the public case projection.';
COMMENT ON COLUMN copyright_notice_email_intake_parses.sender_name_ciphertext IS 'Encrypted optional sender display name.';
COMMENT ON COLUMN copyright_notice_email_intake_parses.subject_ciphertext IS 'Encrypted original email subject.';
COMMENT ON COLUMN copyright_notice_email_intake_parses.body_ciphertext IS 'Encrypted parsed text body supplied to the extraction agent.';
COMMENT ON COLUMN copyright_notice_email_intake_parses.message_id_ciphertext IS 'Encrypted RFC Message-ID retained for case-scoped correspondence threading.';
COMMENT ON COLUMN copyright_notice_email_intake_parses.reply_references_ciphertext IS 'Encrypted bounded RFC reply references retained for case-scoped correspondence threading.';
COMMENT ON COLUMN copyright_notice_email_intake_parses.error_ciphertext IS 'Encrypted bounded parser failure for moderator review; raw parser output is not retained.';
COMMENT ON COLUMN copyright_notice_email_intake_attachments.copyright_notice_email_intake_id IS 'Owning immutable email intake.';
COMMENT ON COLUMN copyright_notice_email_intake_attachments.ordinal IS 'Zero-based MIME attachment order; duplicate attachment bytes remain distinct evidence.';
COMMENT ON COLUMN copyright_notice_email_intake_attachments.filename_ciphertext IS 'Encrypted attachment filename metadata.';
COMMENT ON COLUMN copyright_notice_email_intake_attachments.content_id_ciphertext IS 'Encrypted MIME content identifier metadata.';
COMMENT ON COLUMN copyright_notice_email_intake_attachments.media_type_id IS 'Declared attachment media type.';
COMMENT ON COLUMN copyright_notice_email_intake_attachments.byte_size IS 'Decoded attachment byte size.';
COMMENT ON COLUMN copyright_notice_email_intake_attachments.sha256 IS 'SHA-256 digest computed while streaming the attachment.';
COMMENT ON COLUMN copyright_notice_email_intake_recommendations.copyright_notice_email_intake_id IS 'Live intake that owns this operational output. The same ID scopes its retained recommendation identity.';
COMMENT ON COLUMN copyright_notice_email_intakes.current_recommendation_identity_id IS 'Retained identity of the current advisory result while the private intake remains live.';
COMMENT ON COLUMN copyright_notice_email_intakes.current_recommendation_output_ciphertext IS 'Encrypted current advisory result; detailed agent history may expire independently.';
COMMENT ON COLUMN copyright_notice_email_intakes.recommendation_completed_at IS 'When the current advisory result completed; current dispatch state does not depend on history rows.';
COMMENT ON COLUMN copyright_notice_email_intake_recommendations.input_sha256 IS 'Digest of the exact sanitized extraction input.';
COMMENT ON COLUMN copyright_notice_email_intake_recommendations.prompt_version IS 'Versioned extraction and recommendation prompt.';
COMMENT ON COLUMN copyright_notice_email_intake_recommendations.model IS 'Model identifier recorded for recommendation provenance.';
COMMENT ON COLUMN copyright_notice_email_intake_recommendations.structured_output_ciphertext IS 'Encrypted bounded agent extraction and recommendation.';
COMMENT ON COLUMN copyright_notice_email_intake_reviews.copyright_notice_email_intake_receipt_id IS 'Retained intake receipt identity reviewed by a moderator; the review remains after private source erasure.';
COMMENT ON COLUMN copyright_notice_email_intake_reviews.copyright_notice_email_intake_recommendation_id IS 'Optional advisory recommendation reviewed as provenance.';
COMMENT ON COLUMN copyright_notice_email_intake_reviews.reviewed_at IS 'Moderator-supplied review completion timestamp.';
COMMENT ON COLUMN copyright_notice_email_intake_reviews.reviewed_by_id IS 'Staff member who decided the intake; erased on account deletion.';
COMMENT ON COLUMN copyright_notice_email_intake_reviews.decision IS 'Staff decision: approved opened a case, rejected declined the email as a copyright notice and may have queued a reply, legal_process closed it as legal process such as a subpoena with no reply, case, or claimant-visible event.';
COMMENT ON COLUMN copyright_notice_email_intake_reviews.rationale_ciphertext IS 'Encrypted staff rationale, or for legal_process the encrypted reason; it can name a legal matter and is never logged or returned.';
COMMENT ON COLUMN copyright_notice_email_intake_reviews.promoted_copyright_notice_id IS 'Legal case created by an approved review; null for every other decision.';

-- Current indexes for fresh schema bootstrap.
CREATE INDEX IF NOT EXISTS idx_copyright_notice_email_intakes__received_id
  ON copyright_notice_email_intakes (received_at, id);

CREATE INDEX idx_copyright_notice_email_intakes__raw_media_type_id ON copyright_notice_email_intakes (raw_media_type_id);
CREATE INDEX idx_copyright_notice_email_intakes__raw_storage_object_id
  ON copyright_notice_email_intakes (raw_storage_object_id, id)
  WHERE raw_storage_object_id IS NOT NULL;

CREATE INDEX idx_copyright_notice_email_intake_attachments__media_type_id ON copyright_notice_email_intake_attachments (media_type_id);

COMMENT ON COLUMN copyright_notice_email_intake_recommendation_identities.id IS 'Published UUIDv7 recommendation identity, not an authorization grant.';
COMMENT ON COLUMN copyright_notice_email_intake_recommendation_identities.created_at IS 'Identity creation time derived from its UUIDv7 id.';

CREATE INDEX idx_copyright_notice_email_intake_receipts__reviewed_by
  ON copyright_notice_email_intake_receipts (reviewed_by_id)
  WHERE reviewed_by_id IS NOT NULL;

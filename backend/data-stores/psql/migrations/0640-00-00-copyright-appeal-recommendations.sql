CREATE TABLE copyright_notice_appeal_recommendations (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  copyright_notice_submission_id uuid NOT NULL CONSTRAINT fk_copyright_notice_appeal_recommendations__submission REFERENCES copyright_notice_submissions(id) ON DELETE RESTRICT,
  input_sha256 bytea CHECK (octet_length(input_sha256) = 32),
  prompt_version text CHECK (char_length(prompt_version) BETWEEN 1 AND 100),
  model text CHECK (char_length(model) BETWEEN 1 AND 255),
  recommendation copyright_notice_appeal_recommendation_outcomes CHECK (recommendation IN ('confirm', 'modify', 'reverse', 'uncertain')),
  rationale_ciphertext text CONSTRAINT chk_copyright_notice_appeal_recommendatio__rationale_ciphertext CHECK (char_length(rationale_ciphertext) BETWEEN 1 AND 1048576),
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
  CHECK (num_nonnulls(completed_at, failed_at, expired_at) <= 1),
  CHECK (num_nonnulls(input_sha256, prompt_version, model, recommendation, rationale_ciphertext) = 0
    OR (completed_at IS NOT NULL AND num_nonnulls(input_sha256, prompt_version, model, recommendation, rationale_ciphertext) = 5)),

  CONSTRAINT copyright_appeal_recommendations_id_submission_unique UNIQUE (id, copyright_notice_submission_id),
  CONSTRAINT uq_cop_not_app_rec__submission_id__input_sha256__prompt_version UNIQUE (copyright_notice_submission_id, input_sha256, prompt_version)
);
CREATE INDEX idx_copyright_notice_appeal_recommendations__submission
  ON copyright_notice_appeal_recommendations (copyright_notice_submission_id, id DESC);

COMMENT ON TABLE copyright_notice_appeal_recommendations IS 'Lifecycle and advisory recommendations for a moderator evaluating an ordinary copyright appeal; never an authorization to alter material availability.';
COMMENT ON COLUMN copyright_notice_appeal_recommendations.copyright_notice_submission_id IS 'The immutable ordinary appeal receipt evaluated by the agent.';
COMMENT ON COLUMN copyright_notice_appeal_recommendations.input_sha256 IS 'Digest of the structured appeal and notice context supplied to the model.';
COMMENT ON COLUMN copyright_notice_appeal_recommendations.prompt_version IS 'Versioned advisory recommendation prompt.';
COMMENT ON COLUMN copyright_notice_appeal_recommendations.model IS 'Model identifier recorded for recommendation provenance.';
COMMENT ON COLUMN copyright_notice_appeal_recommendations.recommendation IS 'Bounded advisory disposition for a moderator; no worker acts on it.';
COMMENT ON COLUMN copyright_notice_appeal_recommendations.rationale_ciphertext IS 'Encrypted bounded agent rationale visible only to authorized staff.';

CREATE UNIQUE INDEX uq_cpyrght_ntc_appl_rcmmndtns__active ON copyright_notice_appeal_recommendations(copyright_notice_submission_id)
  WHERE completed_at IS NULL AND failed_at IS NULL AND expired_at IS NULL;
CREATE INDEX idx_cpyrght_ntc_appl_rcmmndtns__active_id ON copyright_notice_appeal_recommendations(id) WHERE status = 'active';

CREATE INDEX idx_cpyrght_ntc_appl_rcmmndtns__payloadless_id ON copyright_notice_appeal_recommendations(id) WHERE input_sha256 IS NULL;

COMMENT ON COLUMN copyright_notice_appeal_recommendations.status IS 'Worker admission status derived from lifecycle timestamps. A replay can complete without storing another copy of an existing result.';
COMMENT ON COLUMN copyright_notice_appeal_recommendations.completed_at IS 'Committed with the advisory output or when an identical output was already stored.';
COMMENT ON COLUMN copyright_notice_appeal_recommendations.failed_at IS 'Definitive terminal worker failure, excluding retries and deferrals.';
COMMENT ON COLUMN copyright_notice_appeal_recommendations.expired_at IS 'Worker finished without a result because the input no longer applies.';

CREATE FUNCTION fn_reject_copyright_ai_output_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF fn_copyright_case_purge_permitted(TG_TABLE_NAME)
      OR (OLD.input_sha256 IS NULL AND current_setting('app.copyright_operational_retention', true) = 'on')
    THEN RETURN OLD; END IF;
  ELSIF OLD.status = 'active' AND NEW.id = OLD.id
    AND NEW.copyright_notice_submission_id = OLD.copyright_notice_submission_id THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'copyright AI outcome is retained' USING ERRCODE = 'check_violation';
END;
$$;
CREATE TRIGGER trigger_copyright_appeal_recommendations_immutable
  BEFORE UPDATE OR DELETE ON copyright_notice_appeal_recommendations
  FOR EACH ROW EXECUTE FUNCTION fn_reject_copyright_ai_output_mutation();

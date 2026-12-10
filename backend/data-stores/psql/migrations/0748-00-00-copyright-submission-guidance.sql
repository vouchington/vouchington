CREATE TABLE copyright_notice_submission_guidance (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  copyright_notice_submission_id uuid NOT NULL CONSTRAINT fk_copyright_notice_submission_guidance__submission REFERENCES copyright_notice_submissions(id) ON DELETE RESTRICT,
  input_sha256 bytea CHECK (octet_length(input_sha256) = 32),
  prompt_version text CHECK (char_length(prompt_version) BETWEEN 1 AND 100),
  model text CHECK (char_length(model) BETWEEN 1 AND 255),
  guidance_ciphertext text CHECK (char_length(guidance_ciphertext) BETWEEN 1 AND 1048576),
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
  CHECK (num_nonnulls(input_sha256, prompt_version, model, guidance_ciphertext) = 0
    OR (completed_at IS NOT NULL AND num_nonnulls(input_sha256, prompt_version, model, guidance_ciphertext) = 4)),

  CONSTRAINT uq_cop_not_sub_gui__submission_id__input_sha256__prompt_version UNIQUE (copyright_notice_submission_id, input_sha256, prompt_version)
);
CREATE INDEX idx_copyright_notice_submission_guidance__submission
  ON copyright_notice_submission_guidance (copyright_notice_submission_id, id DESC);

COMMENT ON TABLE copyright_notice_submission_guidance IS 'Lifecycle and advisory AI guidance for a filed counter-notice or court/CCB filing; never an authorization to decide or alter material availability.';
COMMENT ON COLUMN copyright_notice_submission_guidance.copyright_notice_submission_id IS 'The immutable counter-notice or court/CCB receipt evaluated by the agent.';
COMMENT ON COLUMN copyright_notice_submission_guidance.input_sha256 IS 'Digest of the redacted, sanitized model-visible submission and notice context.';
COMMENT ON COLUMN copyright_notice_submission_guidance.prompt_version IS 'Versioned advisory submission-guidance prompt.';
COMMENT ON COLUMN copyright_notice_submission_guidance.model IS 'Model identifier recorded for guidance provenance.';
COMMENT ON COLUMN copyright_notice_submission_guidance.guidance_ciphertext IS 'Encrypted, bounded advisory output visible only to authorized staff.';

CREATE UNIQUE INDEX uq_copyright_notice_submission_guidance__active ON copyright_notice_submission_guidance(copyright_notice_submission_id)
  WHERE completed_at IS NULL AND failed_at IS NULL AND expired_at IS NULL;
CREATE INDEX idx_copyright_notice_submission_guidance__active_id ON copyright_notice_submission_guidance(id) WHERE status = 'active';

CREATE INDEX idx_copyright_notice_submission_guidance__payloadless_id ON copyright_notice_submission_guidance(id) WHERE input_sha256 IS NULL;

COMMENT ON COLUMN copyright_notice_submission_guidance.status IS 'Worker admission status derived from lifecycle timestamps. A replay can complete without storing another copy of an existing result.';
COMMENT ON COLUMN copyright_notice_submission_guidance.completed_at IS 'Committed with the advisory output or when an identical output was already stored.';
COMMENT ON COLUMN copyright_notice_submission_guidance.failed_at IS 'Definitive terminal worker failure, excluding retries and deferrals.';
COMMENT ON COLUMN copyright_notice_submission_guidance.expired_at IS 'Worker finished without a result because the input no longer applies.';

CREATE TRIGGER trigger_copyright_submission_guidance_immutable
  BEFORE UPDATE OR DELETE ON copyright_notice_submission_guidance
  FOR EACH ROW EXECUTE FUNCTION fn_reject_copyright_ai_output_mutation();

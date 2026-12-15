CREATE TABLE eval_jobs (
  id UUID DEFAULT uuidv7() CONSTRAINT pk_eval_jobs PRIMARY KEY,
  created_at TIMESTAMPTZ GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  eval_set_id UUID NOT NULL,
  requested_by_id UUID NOT NULL,
  due_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revision INTEGER NOT NULL DEFAULT 0,
  has_pending_receipts BOOLEAN NOT NULL DEFAULT FALSE,
  is_pilot BOOLEAN NOT NULL,
  byo_key_id UUID,
  progress JSONB NOT NULL,
  CONSTRAINT fk_eval_jobs__set FOREIGN KEY (eval_set_id) REFERENCES eval_sets ON DELETE CASCADE,
  CONSTRAINT fk_eval_jobs__requester FOREIGN KEY (requested_by_id) REFERENCES users ON DELETE CASCADE
);
CREATE INDEX idx_eval_jobs__set ON eval_jobs (eval_set_id);
CREATE INDEX idx_eval_jobs__requester ON eval_jobs (requested_by_id);
CREATE INDEX idx_eval_jobs__due ON eval_jobs (due_at, id);

COMMENT ON TABLE eval_jobs IS 'In-flight comparisons. Removed at publication or by listDueEvalJobs after the configured window (up to seven days). The eval runner closes outstanding receipts as unavailable at the configured job age (at most fourteen days) and consumes the job when publishing cancelled history.';
COMMENT ON COLUMN eval_jobs.id IS 'UUIDv7 delivery identity.';
COMMENT ON COLUMN eval_jobs.created_at IS 'Admission time derived from the job id.';
COMMENT ON COLUMN eval_jobs.eval_set_id IS 'Frozen case library, deleted with the set.';
COMMENT ON COLUMN eval_jobs.requested_by_id IS 'Actor reauthorized before provider calls.';
COMMENT ON COLUMN eval_jobs.due_at IS 'Next reconciliation time or expiry of the active worker claim.';
COMMENT ON COLUMN eval_jobs.revision IS 'Fences stale workers after a new claim.';
COMMENT ON COLUMN eval_jobs.is_pilot IS 'Single-case pilot selected at admission.';
COMMENT ON COLUMN eval_jobs.byo_key_id IS 'Frozen personal key identity, null for platform billing. Revocation must not switch a pending job to platform billing or a replacement credential.';
COMMENT ON COLUMN eval_jobs.progress IS 'Case and prompt references, remote receipts and partial observations. Never contains credentials.';
COMMENT ON COLUMN eval_jobs.has_pending_receipts IS 'Outstanding batch requests or unposted synchronous usage at the last progress checkpoint. Protects receipts from expiry.';

CREATE TABLE eval_quota_charges (
  id UUID DEFAULT uuidv7() CONSTRAINT pk_eval_quota_charges PRIMARY KEY,
  created_at TIMESTAMPTZ GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  community_id UUID NOT NULL CONSTRAINT fk_eval_quota_charges__community REFERENCES communities ON DELETE CASCADE,
  eval_case_id UUID CONSTRAINT fk_eval_quota_charges__case REFERENCES eval_cases ON DELETE CASCADE,
  eval_job_id UUID CONSTRAINT fk_eval_quota_charges__job REFERENCES eval_jobs ON DELETE CASCADE,
  position INTEGER NOT NULL CONSTRAINT chk_eval_quota_charges__position CHECK (position > 0),
  CONSTRAINT uq_eval_quota_charges__position UNIQUE NULLS NOT DISTINCT (community_id, eval_case_id, position),
  CONSTRAINT uq_eval_quota_charges__job UNIQUE (eval_job_id)
);
CREATE INDEX idx_eval_quota_charges__case ON eval_quota_charges (eval_case_id) WHERE eval_case_id IS NOT NULL;

COMMENT ON TABLE eval_quota_charges IS 'Admission counts reservations and spent positions until community deletion or pilot case deletion, independently of run history retention.';
COMMENT ON COLUMN eval_quota_charges.eval_case_id IS 'Null for a full community run, otherwise the pilot case.';
COMMENT ON COLUMN eval_quota_charges.eval_job_id IS 'Job deletion refunds a reservation by cascade. Publication detaches spent charges first.';
COMMENT ON COLUMN eval_quota_charges.community_id IS 'Community sharing the quota across moderators, sets and changes of slot sponsor.';
COMMENT ON COLUMN eval_quota_charges.position IS 'One-based position claimed within the configured limit. Concurrent requests cannot claim the same position.';

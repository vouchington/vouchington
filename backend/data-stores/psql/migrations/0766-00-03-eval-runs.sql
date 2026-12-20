-- Production classifier_runs deduplicates live decisions. Evals instead retain repeated
-- observations, including failures, for every case and version in a comparison.
CREATE TYPE eval_error_kinds AS ENUM ('provider', 'invalid_output', 'grader', 'spend_cap', 'timeout', 'cancelled');
CREATE TYPE eval_run_statuses AS ENUM ('completed', 'failed', 'cancelled');
CREATE TYPE eval_model_providers AS ENUM ('typesafe', 'openai', 'anthropic', 'gemini');

CREATE TABLE eval_runs (
  id UUID DEFAULT uuidv7() CONSTRAINT pk_eval_runs PRIMARY KEY,
  created_at TIMESTAMPTZ GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  eval_set_id UUID NOT NULL,
  classifier_id UUID NOT NULL,
  community_id UUID,
  requested_by_id UUID,
  byo_key_id UUID,
  job_id UUID,
  retirement_started_at TIMESTAMPTZ,
  status eval_run_statuses NOT NULL,
  attempts_per_arm INTEGER NOT NULL,
  is_complete_suite BOOLEAN NOT NULL,
  planned_cases JSONB NOT NULL,
  currency_code currency_codes NOT NULL DEFAULT 'usd' CONSTRAINT chk_eval_runs__currency CHECK (currency_code = 'usd'),
  agent_cost_microunits BIGINT NOT NULL,
  judge_cost_microunits BIGINT NOT NULL,
  judge_prompt_version_id UUID,
  judge_provider eval_model_providers,
  judge_model TEXT,
  CONSTRAINT chk_eval_runs__amounts CHECK (
    attempts_per_arm > 0 AND agent_cost_microunits >= 0 AND judge_cost_microunits >= 0
  ),
  CONSTRAINT chk_eval_runs__judge CHECK (
    (judge_prompt_version_id IS NULL AND judge_provider IS NULL AND judge_model IS NULL)
    OR (
      judge_prompt_version_id IS NOT NULL
      AND judge_provider IS NOT NULL
      AND judge_model IS NOT NULL
      AND btrim(judge_model) <> ''
    )
  ),
  CONSTRAINT uq_eval_runs__scope UNIQUE (id, eval_set_id, classifier_id),
  CONSTRAINT fk_eval_runs__set FOREIGN KEY (eval_set_id, classifier_id)
    REFERENCES eval_sets (id, classifier_id) ON DELETE CASCADE,
  CONSTRAINT fk_eval_runs__community FOREIGN KEY (community_id) REFERENCES communities ON DELETE CASCADE,
  CONSTRAINT fk_eval_runs__requester FOREIGN KEY (requested_by_id) REFERENCES users ON DELETE SET NULL,
  CONSTRAINT fk_eval_runs__judge_prompt FOREIGN KEY (judge_prompt_version_id)
    REFERENCES classifier_prompt_versions (id) ON DELETE RESTRICT,
  CONSTRAINT fk_eval_runs__currency FOREIGN KEY (currency_code) REFERENCES currencies (code) ON DELETE RESTRICT
);
CREATE INDEX idx_eval_runs__history ON eval_runs (eval_set_id, id DESC) WHERE retirement_started_at IS NULL;
CREATE INDEX idx_eval_runs__retiring ON eval_runs (eval_set_id, retirement_started_at, id DESC)
  WHERE retirement_started_at IS NOT NULL;
CREATE INDEX idx_eval_runs__set_classifier ON eval_runs (eval_set_id, classifier_id);
CREATE INDEX idx_eval_runs__community ON eval_runs (community_id);
CREATE INDEX idx_eval_runs__requester ON eval_runs (requested_by_id);
CREATE INDEX idx_eval_runs__judge_prompt ON eval_runs (judge_prompt_version_id)
  WHERE judge_prompt_version_id IS NOT NULL;
CREATE FUNCTION fn_reject_eval_run_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(OLD) - ARRAY['requested_by_id', 'retirement_started_at', 'created_at']) IS DISTINCT FROM
     (to_jsonb(NEW) - ARRAY['requested_by_id', 'retirement_started_at', 'created_at'])
     OR (NEW.requested_by_id IS NOT NULL AND NEW.requested_by_id IS DISTINCT FROM OLD.requested_by_id)
     OR (OLD.retirement_started_at IS NOT NULL AND NEW.retirement_started_at IS DISTINCT FROM OLD.retirement_started_at)
  THEN
    RAISE EXCEPTION 'eval_runs rows are append-only' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trigger_eval_runs_immutable BEFORE UPDATE ON eval_runs
  FOR EACH ROW EXECUTE FUNCTION fn_reject_eval_run_mutation();

COMMENT ON TABLE eval_runs IS 'Terminal eval history for the comparison screen. Eval service retains the newest configured N per set.';
COMMENT ON COLUMN eval_runs.retirement_started_at IS 'First hidden from history, then drained in pages by evals.retireEvalRuns.';
COMMENT ON COLUMN eval_runs.eval_set_id IS 'Set evaluated, also the history and retention scope.';
COMMENT ON COLUMN eval_runs.classifier_id IS 'Binds every arm to the classifier targeted by this set.';
COMMENT ON COLUMN eval_runs.community_id IS 'Owning community copied from the set, null for global history.';
COMMENT ON COLUMN eval_runs.requested_by_id IS 'Requester, cleared on account deletion.';
COMMENT ON COLUMN eval_runs.job_id IS 'Submission identifier retained after consuming the job for result correlation only. Never authorizes access.';
COMMENT ON COLUMN eval_runs.byo_key_id IS 'Opaque historical key reference, null for platform billing. Never authorizes provider access.';
COMMENT ON COLUMN eval_runs.status IS 'Terminal outcome including partial failures.';
COMMENT ON COLUMN eval_runs.is_complete_suite IS 'Whether admission required every planned attempt regardless of earlier grades.';
COMMENT ON COLUMN eval_runs.planned_cases IS 'Immutable admission roster of case ids, priorities and required flags, including unrun cases.';
COMMENT ON COLUMN eval_runs.attempts_per_arm IS 'Planned repetitions per case for each prompt version.';
COMMENT ON COLUMN eval_runs.agent_cost_microunits IS 'Total classifier cost in microunits.';
COMMENT ON COLUMN eval_runs.judge_cost_microunits IS 'Total grading cost in microunits.';
COMMENT ON COLUMN eval_runs.judge_prompt_version_id IS 'Versioned rubric judge prompt revision used when grading this run, if any.';
COMMENT ON COLUMN eval_runs.judge_provider IS 'Pinned provider that served the judge prompt, if any.';
COMMENT ON COLUMN eval_runs.judge_model IS 'Pinned model resolved from the judge prompt version, if any.';

CREATE TABLE eval_run_case_labels (
  eval_run_id uuid NOT NULL,
  eval_set_id uuid NOT NULL,
  classifier_id uuid NOT NULL,
  eval_case_id uuid NOT NULL,
  position bigint NOT NULL,
  expected_label text NOT NULL,
  CONSTRAINT pk_eval_run_case_labels PRIMARY KEY (eval_run_id, eval_case_id, position),
  CONSTRAINT fk_eval_run_case_labels__run FOREIGN KEY (eval_run_id, eval_set_id, classifier_id)
    REFERENCES eval_runs (id, eval_set_id, classifier_id) ON DELETE CASCADE,
  CONSTRAINT fk_eval_run_case_labels__case FOREIGN KEY (eval_set_id, eval_case_id)
    REFERENCES eval_cases (eval_set_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_eval_run_case_labels__case ON eval_run_case_labels (eval_set_id, eval_case_id);
CREATE TRIGGER trigger_eval_run_case_labels_immutable BEFORE UPDATE ON eval_run_case_labels
  FOR EACH ROW EXECUTE FUNCTION fn_reject_mutation();
COMMENT ON TABLE eval_run_case_labels IS 'Admission labels for scoring and calibration. Eval retention removes them in pages before deleting the run.';
COMMENT ON COLUMN eval_run_case_labels.eval_run_id IS 'Terminal run that owns the snapshot.';
COMMENT ON COLUMN eval_run_case_labels.eval_set_id IS 'Shared scope of the case and run.';
COMMENT ON COLUMN eval_run_case_labels.classifier_id IS 'Classifier in the run scope.';
COMMENT ON COLUMN eval_run_case_labels.eval_case_id IS 'Case selected at admission.';
COMMENT ON COLUMN eval_run_case_labels.position IS 'One-based order within the admitted labels.';
COMMENT ON COLUMN eval_run_case_labels.expected_label IS 'Literal answer at admission. Negative cases have no label rows.';

CREATE TABLE eval_run_arms (
  id UUID DEFAULT uuidv7() CONSTRAINT pk_eval_run_arms PRIMARY KEY,
  created_at TIMESTAMPTZ GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  eval_run_id UUID NOT NULL,
  eval_set_id UUID NOT NULL,
  classifier_id UUID NOT NULL,
  prompt_version_id UUID NOT NULL,
  provider eval_model_providers NOT NULL,
  model TEXT NOT NULL CONSTRAINT chk_eval_run_arms__model CHECK (btrim(model) <> ''),
  provider_batch_ids TEXT[] NOT NULL,
  is_production_equivalent BOOLEAN NOT NULL,
  effective_bounds JSONB,
  CONSTRAINT chk_eval_run_arms__effective_bounds CHECK (
    effective_bounds IS NULL
    OR (
      jsonb_typeof(effective_bounds) = 'object'
      AND effective_bounds ?& ARRAY['default', 'candidates']
      AND effective_bounds - ARRAY['default', 'candidates', 'by_candidate_id'] = '{}'
      AND jsonb_typeof(effective_bounds->'default') = 'object'
      AND (effective_bounds->'default') ?& ARRAY['lower', 'upper']
      AND (effective_bounds->'default') - ARRAY['lower', 'upper'] = '{}'
      AND jsonb_typeof(effective_bounds->'default'->'lower') = 'number'
      AND jsonb_typeof(effective_bounds->'default'->'upper') = 'number'
      AND (effective_bounds->'default'->>'lower')::double precision >= 0
      AND (effective_bounds->'default'->>'upper')::double precision <= 1
      AND (effective_bounds->'default'->>'lower')::double precision < (effective_bounds->'default'->>'upper')::double precision
      AND jsonb_typeof(effective_bounds->'candidates') = 'object'
      AND (NOT (effective_bounds ? 'by_candidate_id') OR jsonb_typeof(effective_bounds->'by_candidate_id') = 'object')
    )
  ),
  CONSTRAINT fk_eval_run_arms__run FOREIGN KEY (eval_run_id, eval_set_id, classifier_id)
    REFERENCES eval_runs (id, eval_set_id, classifier_id) ON DELETE CASCADE,
  CONSTRAINT uq_eval_run_arms__version UNIQUE (eval_run_id, prompt_version_id),
  CONSTRAINT uq_eval_run_arms__scope UNIQUE (id, eval_set_id),
  CONSTRAINT fk_eval_run_arms__prompt FOREIGN KEY (prompt_version_id, classifier_id) REFERENCES classifier_prompt_versions (id, classifier_id) ON DELETE RESTRICT
);
CREATE INDEX idx_eval_run_arms__prompt ON eval_run_arms (prompt_version_id, classifier_id);
CREATE INDEX idx_eval_run_arms__run ON eval_run_arms (eval_run_id, eval_set_id, classifier_id);
CREATE TRIGGER trigger_eval_run_arms_immutable BEFORE UPDATE ON eval_run_arms
  FOR EACH ROW EXECUTE FUNCTION fn_reject_mutation();

COMMENT ON TABLE eval_run_arms IS 'Prompt versions compared in run history. Removed by eval retention once their attempts are gone.';
COMMENT ON COLUMN eval_run_arms.eval_run_id IS 'Comparison containing this arm.';
COMMENT ON COLUMN eval_run_arms.eval_set_id IS 'Ensures attempt cases belong to the same set.';
COMMENT ON COLUMN eval_run_arms.classifier_id IS 'Ensures prompt and run target the same classifier.';
COMMENT ON COLUMN eval_run_arms.prompt_version_id IS 'Write-once prompt used by this arm.';
COMMENT ON COLUMN eval_run_arms.provider IS 'Provider that actually served the arm.';
COMMENT ON COLUMN eval_run_arms.model IS 'Concrete resolved model at execution time.';
COMMENT ON COLUMN eval_run_arms.is_production_equivalent IS 'Whether scores came from the production classifier path and can calibrate its thresholds.';
COMMENT ON COLUMN eval_run_arms.effective_bounds IS 'Default and per-candidate effective lower and upper bounds in effect when this arm was admitted.';
COMMENT ON COLUMN eval_run_arms.provider_batch_ids IS 'Remote batch receipts, empty for synchronous work.';

CREATE TABLE eval_run_arm_verdicts (
  eval_run_arm_id uuid NOT NULL CONSTRAINT fk_eval_run_arm_verdicts__arm REFERENCES eval_run_arms ON DELETE CASCADE,
  case_position integer NOT NULL CONSTRAINT chk_eval_run_arm_verdicts__position CHECK (case_position > 0),
  attempt_number integer NOT NULL CONSTRAINT chk_eval_run_arm_verdicts__ordinal CHECK (attempt_number > 0),
  has_passed boolean,
  CONSTRAINT pk_eval_run_arm_verdicts PRIMARY KEY (eval_run_arm_id, case_position, attempt_number)
);
CREATE TRIGGER trigger_eval_run_arm_verdicts_immutable BEFORE UPDATE ON eval_run_arm_verdicts
  FOR EACH ROW EXECUTE FUNCTION fn_reject_mutation();
COMMENT ON TABLE eval_run_arm_verdicts IS 'Graded outcomes without source material, retained with the arm until eval history pruning. A null grade records an execution error.';
COMMENT ON COLUMN eval_run_arm_verdicts.eval_run_arm_id IS 'Arm that produced the verdict.';
COMMENT ON COLUMN eval_run_arm_verdicts.case_position IS 'One-based position in the immutable run roster.';
COMMENT ON COLUMN eval_run_arm_verdicts.attempt_number IS 'One-based repetition for the case and arm.';
COMMENT ON COLUMN eval_run_arm_verdicts.has_passed IS 'True for a pass, false for a failure and null for an execution error. Retained after case expiry.';

CREATE TABLE eval_attempts (
  id UUID DEFAULT uuidv7() CONSTRAINT pk_eval_attempts PRIMARY KEY,
  created_at TIMESTAMPTZ GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  eval_run_arm_id UUID NOT NULL,
  eval_set_id UUID NOT NULL,
  eval_case_id UUID NOT NULL,
  expected_label_count integer NOT NULL CONSTRAINT chk_eval_attempts__label_count CHECK (expected_label_count >= 0),
  attempt_number INTEGER NOT NULL CONSTRAINT chk_eval_attempts__ordinal CHECK (attempt_number > 0),
  raw_output JSONB,
  candidate_scores JSONB NOT NULL,
  has_passed BOOLEAN,
  grader_detail JSONB,
  currency_code currency_codes NOT NULL DEFAULT 'usd' CONSTRAINT chk_eval_attempts__currency CHECK (currency_code = 'usd'),
  cost_microunits BIGINT NOT NULL CONSTRAINT chk_eval_attempts__cost CHECK (cost_microunits >= 0),
  error_kind eval_error_kinds,
  CONSTRAINT chk_eval_attempts__outcome CHECK ((has_passed IS NULL) = (error_kind IS NOT NULL)),
  CONSTRAINT chk_eval_attempts__scores CHECK (
    jsonb_typeof(candidate_scores) = 'object'
    AND NOT jsonb_path_exists(candidate_scores, 'strict $.* ? (@.type() != "number")')
  ),
  CONSTRAINT uq_eval_attempts__observation UNIQUE (eval_run_arm_id, eval_case_id, attempt_number),
  CONSTRAINT fk_eval_attempts__arm FOREIGN KEY (eval_run_arm_id, eval_set_id)
    REFERENCES eval_run_arms (id, eval_set_id) ON DELETE CASCADE,
  CONSTRAINT fk_eval_attempts__case FOREIGN KEY (eval_set_id, eval_case_id) REFERENCES eval_cases (eval_set_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_eval_attempts__currency FOREIGN KEY (currency_code) REFERENCES currencies (code) ON DELETE RESTRICT
);
CREATE INDEX idx_eval_attempts__case ON eval_attempts (eval_set_id, eval_case_id);
CREATE INDEX idx_eval_attempts__arm ON eval_attempts (eval_run_arm_id, eval_set_id);
CREATE TRIGGER trigger_eval_attempts_immutable BEFORE UPDATE ON eval_attempts
  FOR EACH ROW EXECUTE FUNCTION fn_reject_mutation();

COMMENT ON TABLE eval_attempts IS 'Observations for verdicts and threshold charts.
Retention window: Newest runs_per_set runs per set (default 100, minimum 1, maximum 1000). Attempts cascade on case expiry or are removed in bounded pages after the run leaves history.
Retention owner: evals.retireEvalRuns';
COMMENT ON COLUMN eval_attempts.eval_run_arm_id IS 'Run and prompt that produced the observation.';
COMMENT ON COLUMN eval_attempts.eval_set_id IS 'Common set of the case and arm.';
COMMENT ON COLUMN eval_attempts.eval_case_id IS 'Input snapshot graded.';
COMMENT ON COLUMN eval_attempts.expected_label_count IS 'Exact bound for reading this case’s ordered admission labels.';
COMMENT ON COLUMN eval_attempts.attempt_number IS 'One-based repetition within this case and arm.';
COMMENT ON COLUMN eval_attempts.raw_output IS 'Unmodified model response for internal grading.';
COMMENT ON COLUMN eval_attempts.candidate_scores IS 'Raw numeric scores keyed by frozen candidate for offline threshold analysis.';
COMMENT ON COLUMN eval_attempts.has_passed IS 'Grader verdict, null for an execution error.';
COMMENT ON COLUMN eval_attempts.grader_detail IS 'Internal grader explanation and diagnostics.';
COMMENT ON COLUMN eval_attempts.cost_microunits IS 'Cost attributed to this observation in microunits.';
COMMENT ON COLUMN eval_attempts.error_kind IS 'Failure category for ungraded attempts.';
COMMENT ON COLUMN eval_runs.id IS 'UUIDv7 assigned on insertion.';
COMMENT ON COLUMN eval_runs.created_at IS 'Insertion time derived from the UUIDv7.';
COMMENT ON COLUMN eval_run_arms.id IS 'UUIDv7 assigned on insertion.';
COMMENT ON COLUMN eval_run_arms.created_at IS 'Insertion time derived from the UUIDv7.';
COMMENT ON COLUMN eval_attempts.id IS 'UUIDv7 assigned on insertion.';
COMMENT ON COLUMN eval_attempts.created_at IS 'Insertion time derived from the UUIDv7.';
CREATE INDEX idx_eval_runs__currency ON eval_runs (currency_code);
COMMENT ON COLUMN eval_runs.currency_code IS 'USD denomination of provider costs, matching AI usage records.';
CREATE INDEX idx_eval_attempts__currency ON eval_attempts (currency_code);
COMMENT ON COLUMN eval_attempts.currency_code IS 'USD denomination of provider costs, matching AI usage records.';

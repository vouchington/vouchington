CREATE TYPE eval_grader_kinds AS ENUM ('classifier', 'topics', 'story_choice', 'story_post');
CREATE TYPE eval_case_priorities AS ENUM ('critical', 'high', 'medium', 'low');
CREATE TYPE eval_source_visibilities AS ENUM ('public', 'restricted', 'private', 'custom');

CREATE TABLE eval_sets (
  id uuid DEFAULT uuidv7() CONSTRAINT pk_eval_sets PRIMARY KEY,
  created_at timestamptz GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  classifier_id uuid,
  archived_at timestamptz,
  community_id uuid,
  grader_kind eval_grader_kinds,
  calibration_field text CONSTRAINT uq_eval_sets__calibration_field UNIQUE,
  CONSTRAINT chk_eval_sets__kind CHECK (
    CASE WHEN calibration_field IS NULL THEN classifier_id IS NOT NULL AND grader_kind IS NOT NULL
    ELSE classifier_id IS NULL AND grader_kind IS NULL AND community_id IS NULL
      AND calibration_field IN ('topic_distance','story_distance','spam_similarity','ban_evasion_similarity','search_distance')
    END
  ),
  precision_floor double precision NOT NULL DEFAULT 0.8
    CONSTRAINT chk_eval_sets__precision_floor CHECK (precision_floor BETWEEN 0 AND 1),
  created_by_id uuid,
  CONSTRAINT uq_eval_sets__id_classifier UNIQUE (id, classifier_id),
  CONSTRAINT fk_eval_sets__classifier FOREIGN KEY (classifier_id) REFERENCES classifiers (id) ON DELETE CASCADE,
  CONSTRAINT fk_eval_sets__community FOREIGN KEY (community_id) REFERENCES communities (id) ON DELETE CASCADE,
  CONSTRAINT fk_eval_sets__creator FOREIGN KEY (created_by_id) REFERENCES users (id) ON DELETE SET NULL
);
CREATE INDEX idx_eval_sets__classifier ON eval_sets (classifier_id);
CREATE INDEX idx_eval_sets__community ON eval_sets (community_id, id DESC);
CREATE INDEX idx_eval_sets__creator ON eval_sets (created_by_id) WHERE created_by_id IS NOT NULL;

COMMENT ON TABLE eval_sets IS 'Eval library for administrators and community moderators, removed with its classifier or community. The daily evals case sweep expires frozen cases 90 days after source deletion.';
COMMENT ON COLUMN eval_sets.id IS 'UUIDv7 assigned when the suite is created.';
COMMENT ON COLUMN eval_sets.created_at IS 'Suite creation time from its UUIDv7.';
COMMENT ON COLUMN eval_sets.classifier_id IS 'Classifier whose prompt versions can compete in this suite.';
COMMENT ON COLUMN eval_sets.community_id IS 'Owning community. NULL identifies an administrator-only global suite.';
COMMENT ON COLUMN eval_sets.calibration_field IS 'Global embedding calibration set, independent of prompt runs. Cases retain item keys and model metadata only.';
COMMENT ON COLUMN eval_sets.grader_kind IS 'How to compare attempt output with the expected labels.';
COMMENT ON COLUMN eval_sets.precision_floor IS 'Minimum precision for each suggested classifier threshold.';
COMMENT ON COLUMN eval_sets.created_by_id IS 'Suite creator, cleared at account deletion.';

CREATE TABLE eval_cases (
  id uuid DEFAULT uuidv7() CONSTRAINT pk_eval_cases PRIMARY KEY,
  created_at timestamptz GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  eval_set_id uuid NOT NULL CONSTRAINT fk_eval_cases__set REFERENCES eval_sets (id) ON DELETE CASCADE,
  archived_at timestamptz,
  input_snapshot jsonb NOT NULL,
  source_post_id uuid,
  source_rss_feed_item_id uuid,
  source_story_id uuid,
  source_deleted_at timestamptz,
  source_visibility eval_source_visibilities NOT NULL,
  expected_labels text[] NOT NULL,
  priority eval_case_priorities NOT NULL,
  is_required boolean NOT NULL,
  added_by_id uuid,
  is_revision_case BOOLEAN NOT NULL DEFAULT FALSE,
  has_candidates BOOLEAN NOT NULL DEFAULT FALSE,
  calibration_anchor uuid,
  calibration_target uuid,
  calibration_anchor_hash bytea,
  calibration_target_hash bytea,
  calibration_model text,
  calibration_rank integer,
  calibration_is_match_hint boolean,
  CONSTRAINT uq_eval_cases__calibration_pair UNIQUE
    (eval_set_id, calibration_anchor, calibration_target, calibration_anchor_hash, calibration_target_hash),
  CONSTRAINT chk_eval_cases__calibration_pair CHECK (
    num_nonnulls(calibration_anchor, calibration_target, calibration_anchor_hash, calibration_target_hash,
      calibration_model, calibration_rank) IN (0, 6)
    AND length(calibration_anchor_hash) = 32 AND length(calibration_target_hash) = 32
    AND calibration_rank > 0 AND calibration_anchor <> calibration_target
  ),
  candidate_snapshot jsonb NOT NULL DEFAULT '[]',
  CONSTRAINT uq_eval_cases__set_id UNIQUE (eval_set_id, id),
  CONSTRAINT chk_eval_cases__source CHECK (
    CASE WHEN source_visibility = 'custom' THEN
      num_nonnulls(source_post_id, source_rss_feed_item_id, source_story_id, source_deleted_at) = 0
    ELSE num_nonnulls(source_post_id, source_rss_feed_item_id) <= 1
      AND num_nonnulls(source_rss_feed_item_id, source_story_id) <= 1
      AND num_nonnulls(source_post_id, source_rss_feed_item_id, source_story_id, source_deleted_at) >= 1
    END
  ),
  CONSTRAINT chk_eval_cases__input CHECK (
    jsonb_typeof(input_snapshot) = 'object' AND input_snapshot ?& ARRAY['title', 'body']
    AND input_snapshot - ARRAY['title','body','rss_media_type','moderation_texts','rss_feed_title','published_at'] = '{}'
    AND (NOT input_snapshot ? 'rss_media_type' OR jsonb_typeof(input_snapshot->'rss_media_type') = 'string')
    AND (NOT input_snapshot ? 'moderation_texts' OR jsonb_typeof(input_snapshot->'moderation_texts') = 'array')
    AND (NOT input_snapshot ? 'rss_feed_title' OR jsonb_typeof(input_snapshot->'rss_feed_title') = 'string')
    AND (NOT input_snapshot ? 'published_at' OR jsonb_typeof(input_snapshot->'published_at') = 'string')
    AND jsonb_typeof(input_snapshot->'title') = 'string' AND jsonb_typeof(input_snapshot->'body') = 'string'
  ),
  CONSTRAINT chk_eval_cases__candidates CHECK (jsonb_typeof(candidate_snapshot) = 'array'),
  CONSTRAINT fk_eval_cases__post FOREIGN KEY (source_post_id) REFERENCES posts (id) ON DELETE RESTRICT,
  CONSTRAINT fk_eval_cases__item FOREIGN KEY (source_rss_feed_item_id) REFERENCES rss_feed_items (id) ON DELETE RESTRICT,
  CONSTRAINT fk_eval_cases__story FOREIGN KEY (source_story_id) REFERENCES stories (id) ON DELETE RESTRICT,
  CONSTRAINT fk_eval_cases__added_by FOREIGN KEY (added_by_id) REFERENCES users (id) ON DELETE SET NULL
);
CREATE INDEX idx_eval_cases__unmarked ON eval_cases (id)
  WHERE source_deleted_at IS NULL AND source_visibility <> 'custom';
CREATE INDEX idx_eval_cases__expiry ON eval_cases (source_deleted_at, id) WHERE source_deleted_at IS NOT NULL;
CREATE INDEX idx_eval_cases__post ON eval_cases (source_post_id) WHERE source_post_id IS NOT NULL;
CREATE INDEX idx_eval_cases__item ON eval_cases (source_rss_feed_item_id) WHERE source_rss_feed_item_id IS NOT NULL;
CREATE INDEX idx_eval_cases__story ON eval_cases (source_story_id) WHERE source_story_id IS NOT NULL;
CREATE INDEX idx_eval_cases__added_by ON eval_cases (added_by_id) WHERE added_by_id IS NOT NULL;

COMMENT ON TABLE eval_cases IS 'Frozen classifier inputs for the eval runner and case browser. Cases live with the set unless their source is deleted. The daily sweep removes those cases after 90 days.
Retention owner: evals-expire-cases (background worker, expireEvalCases)';
COMMENT ON COLUMN eval_cases.id IS 'UUIDv7 cursor for case creation order.';
COMMENT ON COLUMN eval_cases.created_at IS 'Case creation time from its UUIDv7.';
COMMENT ON COLUMN eval_cases.eval_set_id IS 'Suite owning this case and its expected answer.';
COMMENT ON COLUMN eval_cases.input_snapshot IS 'Title, body and RSS media type, feed title and publication time, or post image captions, experience bonus requirements and outcome text, without author metadata. Retained after source deletion for runner-only use for up to 90 days or until earlier set removal.';
COMMENT ON COLUMN eval_cases.source_post_id IS 'Optional source post, cleared on physical removal.';
COMMENT ON COLUMN eval_cases.source_rss_feed_item_id IS 'Optional source feed item, cleared on physical removal.';
COMMENT ON COLUMN eval_cases.source_story_id IS 'Story whose title and article summaries were captured, set for story ID and story post captures.';
COMMENT ON COLUMN eval_cases.source_deleted_at IS 'Original source deletion time copied by hourly repair or by the purge transaction before detaching. Readers also check the live source until repair.';
COMMENT ON COLUMN eval_cases.source_visibility IS 'Frozen audience for community isolation and bring-your-own-key eligibility.';
COMMENT ON COLUMN eval_cases.expected_labels IS 'Expected classifier labels, including an empty set for a negative case.';
COMMENT ON COLUMN eval_cases.priority IS 'Weight and pass target used by the suite grader.';
COMMENT ON COLUMN eval_cases.is_required IS 'Whether failure prevents the suite from passing.';
COMMENT ON COLUMN eval_cases.added_by_id IS 'Curator, cleared at account deletion. Never inferred from source authorship.';
COMMENT ON COLUMN eval_cases.is_revision_case IS 'Captured from community prompt revisions with revision IDs as score keys.';
COMMENT ON COLUMN eval_cases.has_candidates IS 'Whether admission froze a nonempty candidate slate.';
COMMENT ON COLUMN eval_cases.calibration_anchor IS 'Source item UUID for this ordered pair, interpreted by the set field.';
COMMENT ON COLUMN eval_cases.calibration_target IS 'Retrieved item UUID for this ordered pair, interpreted by the set field.';
COMMENT ON COLUMN eval_cases.calibration_anchor_hash IS 'SHA-256 of the input used for the anchor vector at sampling.';
COMMENT ON COLUMN eval_cases.calibration_target_hash IS 'SHA-256 of the input used for the target vector at sampling.';
COMMENT ON COLUMN eval_cases.calibration_model IS 'Embedding model and dimension at sampling, used to flag stale scores.';
COMMENT ON COLUMN eval_cases.calibration_rank IS 'One-based retrieval position of the target for this anchor.';
COMMENT ON COLUMN eval_cases.calibration_is_match_hint IS 'Pair evidence suggests a match (true) or mismatch (false). NULL means no evidence. Never a human verdict.';
COMMENT ON COLUMN eval_cases.candidate_snapshot IS 'Ordered story choices at capture time, independent of later retrieval.';

COMMENT ON COLUMN eval_sets.archived_at IS 'Removed from management and new admissions. Retain immutable run history.';
COMMENT ON COLUMN eval_cases.archived_at IS 'Excluded from new runs. Frozen observations still reference this case.';

CREATE TABLE eval_case_community_rules (
  eval_case_id uuid NOT NULL,
  community_agent_prompt_id uuid NOT NULL,
  rule_question community_rule_questions NOT NULL,
  CONSTRAINT pk_eval_case_community_rules PRIMARY KEY (eval_case_id, community_agent_prompt_id),
  CONSTRAINT fk_eval_case_community_rules__case FOREIGN KEY (eval_case_id) REFERENCES eval_cases (id) ON DELETE CASCADE,
  CONSTRAINT fk_eval_case_community_rules__rule FOREIGN KEY (community_agent_prompt_id)
    REFERENCES community_agent_prompts (id) ON DELETE CASCADE
);
CREATE INDEX idx_eval_case_community_rules__rule ON eval_case_community_rules (community_agent_prompt_id);

COMMENT ON TABLE eval_case_community_rules IS 'Each community rule a frozen case scores and the question it was asked. A run leaves the case out while a rule now asks the other question. Rows are removed with their case or rule.
Retention owner: evals-expire-cases (background worker, expireEvalCases)';
COMMENT ON COLUMN eval_case_community_rules.eval_case_id IS 'Frozen case that scores the rule.';
COMMENT ON COLUMN eval_case_community_rules.community_agent_prompt_id IS 'Community rule the case scores.';
COMMENT ON COLUMN eval_case_community_rules.rule_question IS 'Question the rule asked when the case was saved.';

CREATE TABLE eval_case_repair_cursors (
  is_singleton boolean DEFAULT true CONSTRAINT pk_eval_case_repair_cursors PRIMARY KEY
    CONSTRAINT chk_eval_case_repair_cursors__singleton CHECK (is_singleton),
  cursor_case_id uuid,
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TRIGGER trigger_eval_case_repair_cursors_updated_at
BEFORE UPDATE ON eval_case_repair_cursors
FOR EACH ROW EXECUTE FUNCTION fn_update_updated_at();

COMMENT ON COLUMN eval_case_repair_cursors.updated_at IS 'Time of the last committed repair page.';

COMMENT ON TABLE eval_case_repair_cursors IS 'One persistent position for the bounded eval source repair job. Each delivery replaces the position. No case content is stored.';
COMMENT ON COLUMN eval_case_repair_cursors.is_singleton IS 'Only the single shared repair position may exist.';
COMMENT ON COLUMN eval_case_repair_cursors.cursor_case_id IS 'Exclusive descending case ID boundary. NULL starts a new pass. The boundary survives deletion of the case.';

INSERT INTO eval_case_repair_cursors DEFAULT VALUES;

CREATE TYPE experience_template_keys AS ENUM (
  'credit_card', 'bank_account', 'airline_loyalty', 'university',
  'employer', 'citizenship_visa', 'property_management'
);

CREATE TYPE experience_outcomes AS ENUM (
  'approved', 'denied', 'pending', 'counter_offer', 'retention_offer',
  'sign_up_bonus', 'offer', 'waitlisted', 'completed'
);

CREATE TYPE experience_date_precisions AS ENUM ('day', 'month');

CREATE TYPE experience_credit_score_ranges AS ENUM (
  '300-579', '580-669', '670-739', '740-799', '800-850'
);

COMMENT ON TYPE experience_template_keys IS 'Built-in JSON Schema identifiers for topic experience facets.';
COMMENT ON TYPE experience_outcomes IS 'Stable outcomes available to experience template attempts.';
COMMENT ON TYPE experience_date_precisions IS 'A reported calendar day or a month stored as its first day.';
COMMENT ON TYPE experience_credit_score_ranges IS 'Self-reported credit score brackets recorded with financial experiences.';

CREATE TABLE experience_topics (
  topic_id UUID CONSTRAINT pk_experience_topics PRIMARY KEY
    CONSTRAINT fk_experience_topics__topic_id REFERENCES topics(id) ON DELETE CASCADE,
  template_key experience_template_keys NOT NULL
);

COMMENT ON TABLE experience_topics IS 'Additive template facet for any topic. Retained with its owning topic.';
COMMENT ON COLUMN experience_topics.topic_id IS 'The topic that offers this experience template.';
COMMENT ON COLUMN experience_topics.template_key IS 'Built-in template selected for this topic.';

CREATE TABLE topic_merge_experience_templates (
  operation_id UUID CONSTRAINT pk_topic_merge_experience_templates PRIMARY KEY
    CONSTRAINT fk_topic_merge_experience_templates__operation_id
    REFERENCES topic_merge_operations(id) ON DELETE CASCADE,
  template_key experience_template_keys
);

COMMENT ON TABLE topic_merge_experience_templates IS 'Explicit facet selection for a topic merge, retained with the operation.';
COMMENT ON COLUMN topic_merge_experience_templates.operation_id IS 'The merge that owns the selection.';
COMMENT ON COLUMN topic_merge_experience_templates.template_key IS 'Selected template, or NULL to leave the merged topic without a template.';

CREATE TABLE experiences (
  post_id UUID CONSTRAINT pk_experiences PRIMARY KEY
    CONSTRAINT fk_experiences__post_id REFERENCES posts(id) ON DELETE CASCADE,
  template_key experience_template_keys,
  attempt_key TEXT,
  outcome experience_outcomes,
  outcome_text TEXT,
  occurred_on DATE,
  occurred_precision experience_date_precisions,
  subject_individual_id UUID
    CONSTRAINT fk_experiences__subject_individual_id REFERENCES individuals(id) ON DELETE SET NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT chk_experiences__outcome_shape CHECK (
    (template_key IS NULL AND outcome IS NULL AND attempt_key IS NULL
      AND outcome_text IS NOT NULL AND char_length(btrim(outcome_text)) BETWEEN 1 AND 140)
    OR (template_key IS NOT NULL AND outcome IS NOT NULL AND outcome_text IS NULL)
  ),
  CONSTRAINT chk_experiences__occurrence_shape CHECK (
    (occurred_on IS NULL) = (occurred_precision IS NULL)
    AND (occurred_precision IS DISTINCT FROM 'month' OR EXTRACT(DAY FROM occurred_on) = 1)
  ),
  CONSTRAINT chk_experiences__details_object CHECK (jsonb_typeof(details) = 'object')
);

CREATE INDEX idx_experiences__subject_individual_id__post_id
  ON experiences (subject_individual_id, post_id DESC) WHERE subject_individual_id IS NOT NULL;
CREATE INDEX idx_experiences__template_key__post_id
  ON experiences (template_key, post_id DESC) WHERE template_key IS NOT NULL;
CREATE INDEX idx_experiences__outcome__post_id
  ON experiences (outcome, post_id DESC) WHERE outcome IS NOT NULL;

COMMENT ON TABLE experiences IS 'First-hand report attached to a post. Retired with the owning post.';
COMMENT ON COLUMN experiences.post_id IS 'One-to-one owner post.';
COMMENT ON COLUMN experiences.template_key IS 'Selected JSON Schema, or NULL for a free-form experience.';
COMMENT ON COLUMN experiences.attempt_key IS 'Stable attempt identifier from the selected template.';
COMMENT ON COLUMN experiences.outcome IS 'Stable template outcome. NULL for free-form experiences.';
COMMENT ON COLUMN experiences.outcome_text IS 'Free-form outcome, displayed as neutral text.';
COMMENT ON COLUMN experiences.occurred_on IS 'Reported local calendar date, or first day of a month-only report.';
COMMENT ON COLUMN experiences.occurred_precision IS 'Granularity of the reported calendar date.';
COMMENT ON COLUMN experiences.subject_individual_id IS 'Individual whose first-hand experience is reported.';
COMMENT ON COLUMN experiences.details IS 'Display-only template values, validated against the selected JSON Schema.';

CREATE TABLE financial_experiences (
  post_id UUID CONSTRAINT pk_financial_experiences PRIMARY KEY
    CONSTRAINT fk_financial_experiences__post_id REFERENCES experiences(post_id) ON DELETE CASCADE,
  credit_score_range experience_credit_score_ranges NOT NULL
);

CREATE INDEX idx_financial_experiences__credit_score_range__post_id
  ON financial_experiences (credit_score_range, post_id DESC);

COMMENT ON TABLE financial_experiences IS 'Optional score bracket for credit card and bank account insights. Retired with the owning experience.';
COMMENT ON COLUMN financial_experiences.post_id IS 'The financial experience supplying this score bracket.';
COMMENT ON COLUMN financial_experiences.credit_score_range IS 'Credit score bracket recorded at the time of the experience.';

CREATE TABLE credit_card_experiences (
  post_id UUID CONSTRAINT pk_credit_card_experiences PRIMARY KEY
    CONSTRAINT fk_credit_card_experiences__post_id REFERENCES experiences(post_id) ON DELETE CASCADE,
  credit_limit_minor_units BIGINT NOT NULL CHECK (credit_limit_minor_units >= 0),
  credit_limit_currency_code currency_codes NOT NULL
    CONSTRAINT fk_credit_card_experiences__credit_limit_currency_code REFERENCES currencies(code) ON DELETE RESTRICT
);

CREATE INDEX idx_credit_card_experiences__credit_limit_currency_code
  ON credit_card_experiences (credit_limit_currency_code);

COMMENT ON TABLE credit_card_experiences IS 'Optional credit limit used in card insights. Retired with the owning experience.';
COMMENT ON COLUMN credit_card_experiences.post_id IS 'The card experience supplying this credit limit.';
COMMENT ON COLUMN credit_card_experiences.credit_limit_minor_units IS 'Approved credit limit in currency minor units.';
COMMENT ON COLUMN credit_card_experiences.credit_limit_currency_code IS 'Currency in which the credit limit was reported.';

CREATE TABLE bank_account_experiences (
  post_id UUID CONSTRAINT pk_bank_account_experiences PRIMARY KEY
    CONSTRAINT fk_bank_account_experiences__post_id REFERENCES experiences(post_id) ON DELETE CASCADE,
  bonus_requirements TEXT NOT NULL
);

COMMENT ON TABLE bank_account_experiences IS 'Bank offer text used by the moderation admission query. Retired with the owning experience.';
COMMENT ON COLUMN bank_account_experiences.post_id IS 'The bank account experience supplying the offer text.';
COMMENT ON COLUMN bank_account_experiences.bonus_requirements IS 'Author-reported requirements for receiving a bonus.';

INSERT INTO experience_topics (topic_id, template_key)
SELECT id, CASE topic_type WHEN 'card' THEN 'credit_card' ELSE 'bank_account' END::experience_template_keys
FROM topics
WHERE topic_type IN ('card', 'bank_account') AND deleted_at IS NULL AND merged_into_topic_id IS NULL;

CREATE FUNCTION fn_ensure_experience_topic() RETURNS trigger AS $$
BEGIN
  INSERT INTO experience_topics (topic_id, template_key)
  VALUES (NEW.id, CASE NEW.topic_type WHEN 'card' THEN 'credit_card' ELSE 'bank_account' END::experience_template_keys)
  ON CONFLICT (topic_id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trigger_default_experience_topic
AFTER INSERT ON topics
FOR EACH ROW WHEN (NEW.topic_type IN ('card', 'bank_account'))
EXECUTE FUNCTION fn_ensure_experience_topic();

-- Decode the old document once when moving its typed fields into relational storage.
WITH legacy AS (
  SELECT p.id, p.experience_template_key,
    data.result, data.application_date, data.credit_score_range,
    data.credit_limit, data.bonus_requirements,
    author.individual_id,
    p.structured_data - ARRAY[
      'vertical', 'schema_version', 'topic_ids', 'result', 'application_date',
      'credit_score_range', 'credit_limit', 'bonus_requirements'
    ] AS details
  FROM posts p
  LEFT JOIN users author ON author.id = p.created_by_id
  CROSS JOIN LATERAL jsonb_to_record(p.structured_data) AS data(
    result text, application_date date, credit_score_range text, credit_limit jsonb, bonus_requirements text
  )
  WHERE p.post_type = 'experience' AND p.structured_data IS NOT NULL
),
inserted AS (
  INSERT INTO experiences (post_id, template_key, outcome, occurred_on, occurred_precision, subject_individual_id, details)
  SELECT id, experience_template_key::experience_template_keys, result::experience_outcomes,
    application_date, CASE WHEN application_date IS NOT NULL THEN 'day'::experience_date_precisions END,
    individual_id, details
  FROM legacy RETURNING post_id
),
financial AS (
  INSERT INTO financial_experiences (post_id, credit_score_range)
  SELECT legacy.id, legacy.credit_score_range::experience_credit_score_ranges
  FROM legacy JOIN inserted ON inserted.post_id = legacy.id
  WHERE legacy.credit_score_range IS NOT NULL
),
card AS (
  INSERT INTO credit_card_experiences (post_id, credit_limit_minor_units, credit_limit_currency_code)
  SELECT legacy.id, credit.amount, credit.currency
  FROM legacy JOIN inserted ON inserted.post_id = legacy.id
  CROSS JOIN LATERAL jsonb_to_record(legacy.credit_limit) AS credit(amount bigint, currency currency_codes)
  WHERE credit.amount IS NOT NULL AND credit.currency IS NOT NULL
)
INSERT INTO bank_account_experiences (post_id, bonus_requirements)
SELECT legacy.id, legacy.bonus_requirements
FROM legacy JOIN inserted ON inserted.post_id = legacy.id
WHERE legacy.bonus_requirements IS NOT NULL;

CREATE FUNCTION fn_experience_post_data(target_post_id UUID) RETURNS JSONB
STABLE LANGUAGE sql AS $$
  SELECT experience.details || jsonb_strip_nulls(jsonb_build_object(
    'vertical', experience.template_key,
    'schema_version', CASE WHEN experience.template_key IS NOT NULL THEN 1 END,
    'topic_ids', COALESCE((
      SELECT jsonb_agg(tag.topic_id ORDER BY tag.order_index)
      FROM post_experience_topics tag WHERE tag.post_id = target_post_id
    ), '[]'::jsonb),
    'attempt', experience.attempt_key,
    'result', experience.outcome,
    'outcome_text', experience.outcome_text,
    'application_date', experience.occurred_on,
    'occurred_precision', experience.occurred_precision,
    'credit_score_range', financial.credit_score_range,
    'credit_limit', CASE WHEN card.post_id IS NOT NULL THEN
      jsonb_build_object('amount', card.credit_limit_minor_units, 'currency', card.credit_limit_currency_code)
      END,
    'bonus_requirements', bank.bonus_requirements
  ))
  FROM experiences experience
  LEFT JOIN financial_experiences financial ON financial.post_id = experience.post_id
  LEFT JOIN credit_card_experiences card ON card.post_id = experience.post_id
  LEFT JOIN bank_account_experiences bank ON bank.post_id = experience.post_id
  WHERE experience.post_id = target_post_id
$$;

-- The managed view is recreated after fixed migrations with the relational projection.
-- squawk-ignore ban-drop-view -- The prelaunch cutover rebuilds this managed projection in the same migration run.
DROP VIEW IF EXISTS view_posts;

CREATE OR REPLACE TRIGGER trigger_posts_updated_at
BEFORE UPDATE OF
  post_type,
  title,
  markdown,
  ai_summary_markdown,
  parent_post_id,
  root_post_id,
  broadcast,
  privacy,
  is_anonymous,
  community_id,
  clearance_changed_at,
  clearance_version,
  clearance_changed_by_id,
  clearance_public_reason_code,
  clearance_is_platform_override,
  has_creation_moderation_bypass,
  approved_at,
  rejected_at,
  in_review_at,
  created_by_id,
  updated_by_id,
  deleted_at,
  deleted_by_id,
  archived_at,
  archived_by_id,
  declared_language,
  gemini_embedding_2_input_sha256,
  gemini_embedding_2_embedding,
  gemini_embedding_2_embedding_created_at,
  gemini_embedding_2_input_token_count
ON posts
FOR EACH ROW
EXECUTE FUNCTION fn_update_updated_at();
-- squawk-ignore ban-drop-column -- The prelaunch cutover has copied the data to its new owner.
ALTER TABLE posts DROP COLUMN experience_template_key, DROP COLUMN structured_data;

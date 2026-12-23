import {
  POST_CLASSIFIER_PROMPT,
  POST_CLASSIFIER_REMOTE_QUESTIONS,
} from '@voucha/types/entities/post-classifier'
import { POST_CLASSIFIER_SYSTEM_USERNAME } from '@voucha/types/entities/user-constants'
import { buildSystemUserUpsertSQL } from './utils/system-user-seed.mts'

const MODEL_CLASS = 'gemini/decision'
const MODEL_VERSION = '2'
// Calibrated for Gemini Decision 2. Recalibrate before changing the model.
const LOWER = '0.2500'
const UPPER = '0.7000'
// Gemini Decision 2 over-scores `vague-post`, so that label needs a higher bar to be applied.
const UPPER_BY_TOPIC_SLUG: Readonly<Record<string, string>> = { 'vague-post': '0.9000' }
const topicSlugs = POST_CLASSIFIER_REMOTE_QUESTIONS.map(question => question.topicSlug)
const topicValues = topicSlugs.map(slug => `('${slug}')`).join(', ')
const thresholdValues = topicSlugs
  .map(slug => `('${slug}', ${UPPER_BY_TOPIC_SLUG[slug] ?? UPPER}::numeric)`)
  .join(', ')

/** loaded by path by the config-driven migration runner */
export default function generateSeedPostClassifierSQL(): string {
  return `${buildSystemUserUpsertSQL(POST_CLASSIFIER_SYSTEM_USERNAME)}

DO $post_classifier_topics$ BEGIN
  IF (SELECT COUNT(*) FROM topics WHERE slug IN (${topicSlugs.map(slug => `'${slug}'`).join(', ')})
    AND topic_type = 'topic' AND deleted_at IS NULL AND merged_into_topic_id IS NULL)
    != ${topicSlugs.length} THEN
    RAISE EXCEPTION 'post classifier seed requires all canonical topics';
  END IF;
END $post_classifier_topics$;

INSERT INTO classifiers (slug, primitive, candidate_kind, activated_at, created_by_id)
SELECT '${POST_CLASSIFIER_SYSTEM_USERNAME}', 'noul', 'topic', CURRENT_TIMESTAMP, actor.id
FROM users actor
WHERE actor.username = '${POST_CLASSIFIER_SYSTEM_USERNAME}' AND actor.platform_account_kind = 'system'
ON CONFLICT (slug) DO NOTHING;

UPDATE classifier_prompt_versions
SET deactivated_at = CURRENT_TIMESTAMP
WHERE classifier_id = (SELECT id FROM classifiers WHERE slug = '${POST_CLASSIFIER_SYSTEM_USERNAME}')
  AND activated_at IS NOT NULL AND deactivated_at IS NULL AND deleted_at IS NULL
  AND (
    prompt != $post_classifier_prompt$${POST_CLASSIFIER_PROMPT}$post_classifier_prompt$
    OR model_class != '${MODEL_CLASS}'
    OR model_version IS DISTINCT FROM '${MODEL_VERSION}'
    OR default_lower_threshold != ${LOWER}
    OR default_upper_threshold != ${UPPER}
  );

INSERT INTO classifier_prompt_versions (
  classifier_id, prompt, model_class, model_version,
  default_lower_threshold, default_upper_threshold, activated_at, created_by_id
)
SELECT classifier.id, $post_classifier_prompt$${POST_CLASSIFIER_PROMPT}$post_classifier_prompt$,
  '${MODEL_CLASS}', '${MODEL_VERSION}',
  ${LOWER}, ${UPPER}, CURRENT_TIMESTAMP, actor.id
FROM classifiers classifier
JOIN users actor ON actor.username = '${POST_CLASSIFIER_SYSTEM_USERNAME}'
  AND actor.platform_account_kind = 'system'
WHERE classifier.slug = '${POST_CLASSIFIER_SYSTEM_USERNAME}'
  AND NOT EXISTS (
    SELECT 1 FROM classifier_prompt_versions prompt
    WHERE prompt.classifier_id = classifier.id
      AND prompt.activated_at IS NOT NULL AND prompt.deactivated_at IS NULL
      AND prompt.deleted_at IS NULL
  );

INSERT INTO classifier_candidates (
  classifier_id, candidate_kind, topic_id, created_by_id
)
SELECT classifier.id, 'topic', topic.id, actor.id
FROM classifiers classifier
JOIN users actor ON actor.username = '${POST_CLASSIFIER_SYSTEM_USERNAME}'
  AND actor.platform_account_kind = 'system'
JOIN (VALUES ${topicValues}) AS required(slug) ON TRUE
JOIN topics topic ON topic.slug = required.slug AND topic.topic_type = 'topic'
  AND topic.deleted_at IS NULL AND topic.merged_into_topic_id IS NULL
WHERE classifier.slug = '${POST_CLASSIFIER_SYSTEM_USERNAME}'
  AND NOT EXISTS (
    SELECT 1 FROM classifier_candidates candidate
    WHERE candidate.classifier_id = classifier.id AND candidate.topic_id = topic.id
      AND candidate.community_id IS NULL AND candidate.deleted_at IS NULL
  )
ON CONFLICT DO NOTHING;

-- A changed seeded bound replaces the revision this seed wrote. Staff revisions have another
-- author and are kept.
UPDATE classifier_candidate_thresholds threshold
SET deactivated_at = GREATEST(clock_timestamp(), threshold.activated_at), deactivated_by_id = actor.id
FROM classifiers classifier
JOIN classifier_prompt_versions prompt ON prompt.classifier_id = classifier.id
  AND prompt.activated_at IS NOT NULL AND prompt.deactivated_at IS NULL
  AND prompt.deleted_at IS NULL
JOIN classifier_candidates candidate ON candidate.classifier_id = classifier.id
  AND candidate.community_id IS NULL AND candidate.deleted_at IS NULL
JOIN topics topic ON topic.id = candidate.topic_id
JOIN (VALUES ${thresholdValues}) AS seeded(slug, upper) ON seeded.slug = topic.slug
JOIN users actor ON actor.username = '${POST_CLASSIFIER_SYSTEM_USERNAME}'
  AND actor.platform_account_kind = 'system'
WHERE classifier.slug = '${POST_CLASSIFIER_SYSTEM_USERNAME}'
  AND threshold.candidate_id = candidate.id AND threshold.prompt_version_id = prompt.id
  AND threshold.deactivated_at IS NULL AND threshold.created_by_id = actor.id
  AND (
    threshold.lower_threshold_override IS DISTINCT FROM ${LOWER}
    OR threshold.upper_threshold_override IS DISTINCT FROM seeded.upper
  );

INSERT INTO classifier_candidate_thresholds (
  classifier_id, candidate_id, prompt_version_id,
  lower_threshold_override, upper_threshold_override, created_by_id
)
SELECT classifier.id, candidate.id, prompt.id, ${LOWER}, seeded.upper, actor.id
FROM classifiers classifier
JOIN classifier_prompt_versions prompt ON prompt.classifier_id = classifier.id
  AND prompt.activated_at IS NOT NULL AND prompt.deactivated_at IS NULL
  AND prompt.deleted_at IS NULL
JOIN classifier_candidates candidate ON candidate.classifier_id = classifier.id
  AND candidate.candidate_kind = 'topic' AND candidate.community_id IS NULL
  AND candidate.deleted_at IS NULL
JOIN topics topic ON topic.id = candidate.topic_id
  AND topic.deleted_at IS NULL AND topic.merged_into_topic_id IS NULL
JOIN (VALUES ${thresholdValues}) AS seeded(slug, upper) ON seeded.slug = topic.slug
JOIN users actor ON actor.username = '${POST_CLASSIFIER_SYSTEM_USERNAME}'
  AND actor.platform_account_kind = 'system'
WHERE classifier.slug = '${POST_CLASSIFIER_SYSTEM_USERNAME}'
  AND NOT EXISTS (
    SELECT 1 FROM classifier_candidate_thresholds threshold
    WHERE threshold.candidate_id = candidate.id AND threshold.prompt_version_id = prompt.id
      AND threshold.deactivated_at IS NULL
  )
ON CONFLICT DO NOTHING;`
}

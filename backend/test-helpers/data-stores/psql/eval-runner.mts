import { randomUUID } from 'node:crypto'
import { write } from '@data-stores/psql'

export async function createEvalPrompt(
  classifierId: string,
  provider: 'anthropic' | 'openai' | 'gemini' = 'anthropic',
  prompt = 'Select matching topics.',
  thresholds: { lower: number; upper: number } = { lower: 0.25, upper: 0.75 },
) {
  const { rows } = await write<{ id: string }>(
    `/* createEvalPrompt */
     INSERT INTO classifier_prompt_versions
       (classifier_id,prompt,model_class,model_version,default_lower_threshold,default_upper_threshold)
     VALUES ($1,$4,$2,$3,$5,$6) RETURNING id`,
    [
      classifierId,
      provider === 'gemini'
        ? 'gemini/flash'
        : provider === 'openai'
          ? 'openai/luna'
          : 'claude/haiku',
      provider === 'openai' ? '6' : null,
      prompt,
      thresholds.lower,
      thresholds.upper,
    ],
  )
  return rows[0]!.id
}

export async function createScoreClassifierFixture(topicId: string) {
  const {
    rows: [classifier],
  } = await write<{ id: string }>(
    `/* createScoreClassifierFixture */
     INSERT INTO classifiers (slug, primitive, candidate_kind, activated_at)
     VALUES ($1, 'score', 'topic', CURRENT_TIMESTAMP)
     RETURNING id`,
    [`score-classifier-${randomUUID()}`],
  )
  const classifierId = classifier!.id
  const {
    rows: [prompt],
  } = await write<{ id: string }>(
    `/* createScoreClassifierPrompt */
     INSERT INTO classifier_prompt_versions (
       classifier_id, prompt, model_class, model_version,
       default_lower_threshold, default_upper_threshold, activated_at
     ) VALUES ($1, 'Score {{candidate}}.', 'openai/luna', '6', 0.2500, 0.7500, CURRENT_TIMESTAMP)
     RETURNING id`,
    [classifierId],
  )
  const promptVersionId = prompt!.id
  const {
    rows: [candidate],
  } = await write<{ id: string }>(
    `/* createScoreClassifierCandidate */
     INSERT INTO classifier_candidates (classifier_id, candidate_kind, topic_id)
     VALUES ($1, 'topic', $2)
     RETURNING id`,
    [classifierId, topicId],
  )
  const candidateId = candidate!.id
  await write(
    `/* createScoreClassifierThreshold */
     INSERT INTO classifier_candidate_thresholds (classifier_id, candidate_id, prompt_version_id)
     VALUES ($1, $2, $3)`,
    [classifierId, candidateId, promptVersionId],
  )
  const {
    rows: [batchPrompt],
  } = await write<{ id: string }>(
    `/* createScoreClassifierBatchPrompt */
     INSERT INTO classifier_prompt_versions (
       classifier_id, prompt, model_class, model_version,
       default_lower_threshold, default_upper_threshold
     ) VALUES ($1, 'Score {{candidate}}.', 'claude/haiku', NULL, 0.2500, 0.7500)
     RETURNING id`,
    [classifierId],
  )
  return { classifierId, promptVersionId, batchPromptVersionId: batchPrompt!.id, candidateId }
}

export async function addTopicCandidate(
  classifierId: string,
  topicId: string,
  promptVersionId: string,
) {
  const {
    rows: [candidate],
  } = await write<{ id: string }>(
    `/* addEvalTopicCandidate */
     INSERT INTO classifier_candidates (classifier_id, candidate_kind, topic_id)
     VALUES ($1, 'topic', $2)
     RETURNING id`,
    [classifierId, topicId],
  )
  const candidateId = candidate!.id
  await write(
    `/* addEvalTopicCandidateThreshold */
     INSERT INTO classifier_candidate_thresholds (classifier_id, candidate_id, prompt_version_id)
     VALUES ($1, $2, $3)`,
    [classifierId, candidateId, promptVersionId],
  )
  return candidateId
}

export async function makeEvalDue(id: string) {
  await write('/* makeEvalDue */ UPDATE eval_jobs SET due_at=now() WHERE id=$1', [id])
}

export async function productionEffects(postId: string) {
  const { rows } = await write(
    `/* evalProductionEffects */
     SELECT EXISTS(SELECT FROM classifier_runs WHERE post_id=$1) AS classified,
       EXISTS(SELECT FROM post_topic_recommendations WHERE post_id=$1) AS tagged,
       EXISTS(SELECT FROM story_posts WHERE post_id=$1) AS assigned,
       EXISTS(SELECT FROM agent_moderations WHERE post_id=$1) AS moderated`,
    [postId],
  )
  return rows[0]
}

export async function retireEvalPrompt(id: string) {
  await write(
    '/* retireEvalPrompt */ UPDATE classifier_prompt_versions SET deleted_at=now() WHERE id=$1',
    [id],
  )
}

export async function restrictEvalSource(caseId: string, postId: string, visibility: string) {
  await write(
    '/* restrictPersonalEvalCase */ UPDATE eval_cases SET source_visibility=$1,source_post_id=$3 WHERE id=$2',
    [visibility, caseId, postId],
  )
}

export async function personalProgress(job: string) {
  return (
    await write('/* personalEvalProgress */ SELECT progress FROM eval_jobs WHERE id=$1', [job])
  ).rows
}

export async function findEvalJobIdForSet(evalSetId: string) {
  const { rows } = await write<{ id: string }>(
    `/* findEvalJobIdForSet */ SELECT id FROM eval_jobs WHERE eval_set_id = $1 LIMIT 1`,
    [evalSetId],
  )
  return rows[0]?.id ?? null
}

export async function createStoryPostTestClassifier(
  slug: string,
  provider: 'anthropic' | 'openai' | 'gemini' = 'anthropic',
) {
  const { rows: classifiers } = await write<{ id: string }>(
    `/* testStoryPostClassifier */
     INSERT INTO classifiers (slug, primitive, candidate_kind, activated_at)
     VALUES ($1, 'generate', 'story', CURRENT_TIMESTAMP)
     RETURNING id`,
    [slug],
  )
  const classifierId = classifiers[0]!.id
  const { rows: prompts } = await write<{ id: string }>(
    `/* testStoryPostPrompt */
     INSERT INTO classifier_prompt_versions
       (classifier_id, prompt, model_class, model_version, default_lower_threshold, default_upper_threshold)
     VALUES ($1, 'Write a factual title and summary.', $2, $3, 0, 1)
     RETURNING id`,
    [
      classifierId,
      provider === 'gemini'
        ? 'gemini/flash'
        : provider === 'openai'
          ? 'openai/luna'
          : 'claude/haiku',
      provider === 'gemini' ? '3.5' : provider === 'openai' ? '6' : '5.5',
    ],
  )
  return { classifierId, promptVersionId: prompts[0]!.id }
}

export async function removeStoryPostTestClassifier(classifierId: string, promptVersionId: string) {
  await write(
    '/* cleanupStoryPostTestPrompt */ DELETE FROM classifier_prompt_versions WHERE id = $1',
    [promptVersionId],
  )
  await write('/* cleanupStoryPostTestClassifier */ DELETE FROM classifiers WHERE id = $1', [
    classifierId,
  ])
}

export async function createStoryPostTestJudgePrompt(modelVersion: string | null) {
  const { rows: owners } = await write<{ id: string }>(
    "/* findStoryPostJudge */ SELECT id FROM classifiers WHERE slug = 'story-post-judge'",
  )
  const { rows } = await write<{ id: string }>(
    `/* insertTestJudgePrompt */
     INSERT INTO classifier_prompt_versions
       (classifier_id, prompt, model_class, model_version, default_lower_threshold, default_upper_threshold)
     VALUES ($1, 'Custom judge', 'openai/luna', $2, 0, 1)
     RETURNING id`,
    [owners[0]!.id, modelVersion],
  )
  return rows[0]!.id
}

export async function removeClassifierPromptVersion(promptVersionId: string) {
  await write('/* cleanupCustomJudge */ DELETE FROM classifier_prompt_versions WHERE id = $1', [
    promptVersionId,
  ])
}

export async function listRecentEvalUsageSlugs() {
  const { rows } = await write<{ agent_slug: string }>(
    `/* evalUsageSlugs */
     SELECT agent_slug FROM ai_usage_records
     WHERE agent_slug IN ('eval', 'eval-judge')
     ORDER BY id DESC LIMIT 10`,
  )
  return rows.map(row => row.agent_slug)
}

import { randomUUID } from 'node:crypto'
import { write } from '@data-stores/psql'

export async function createEvalPrompt(
  classifierId: string,
  provider: 'anthropic' | 'openai' | 'gemini' | 'flash' = 'anthropic',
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
        ? 'gemini/decision'
        : provider === 'flash'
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
     ) VALUES ($1, 'Score {{candidate}}.', 'openai/luna', NULL, 0.2500, 0.7500)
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

// Personal suites normally contain custom text. Exercise the reader with each public source kind.
export async function setPersonalEvalSource(
  caseId: string,
  source: 'post' | 'item' | 'story',
  id: string,
) {
  await write(
    `/* setPersonalEvalSource */
     UPDATE eval_cases SET source_visibility='public', source_post_id=$2,
       source_rss_feed_item_id=$3, source_story_id=$4 WHERE id=$1`,
    [
      caseId,
      source === 'post' ? id : null,
      source === 'item' ? id : null,
      source === 'story' ? id : null,
    ],
  )
}

import { write } from '@data-stores/psql'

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

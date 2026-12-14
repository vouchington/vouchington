import { write } from '@data-stores/psql'

export async function createEvalPrompt(
  classifierId: string,
  provider: 'anthropic' | 'openai' | 'gemini' = 'anthropic',
) {
  const { rows } = await write<{ id: string }>(
    `/* createEvalPrompt */
     INSERT INTO classifier_prompt_versions
       (classifier_id,prompt,model_class,model_version,default_lower_threshold,default_upper_threshold)
     VALUES ($1,'Select matching topics.',$2,$3,0.25,0.75) RETURNING id`,
    [
      classifierId,
      provider === 'gemini'
        ? 'gemini/flash'
        : provider === 'openai'
          ? 'openai/luna'
          : 'claude/haiku',
      provider === 'openai' ? '6' : null,
    ],
  )
  return rows[0]!.id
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

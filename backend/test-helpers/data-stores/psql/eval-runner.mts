import { write } from '@data-stores/psql'

export async function createEvalPrompt(classifierId: string) {
  const { rows } = await write<{ id: string }>(
    `/* createEvalPrompt */
     INSERT INTO classifier_prompt_versions
       (classifier_id,prompt,model_name,model_provider,default_lower_threshold,default_upper_threshold)
     VALUES ($1,'Select matching topics.','gpt-6-luna','openai',0.25,0.75) RETURNING id`,
    [classifierId],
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

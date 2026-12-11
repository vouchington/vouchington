import { read } from '@data-stores/psql'
import sql, { type SQLStatement } from 'sql-template-strings'
import {
  getTopicExperienceIndexMinimum,
  topicExperienceInsightsConfig,
} from './insights-config.mts'

export async function topicExperienceIndexEligibility(
  topicId: SQLStatement,
): Promise<SQLStatement> {
  await topicExperienceInsightsConfig.waitForInitialization()
  const minimum = getTopicExperienceIndexMinimum()
  return sql`(
    SELECT COUNT(*) = ${minimum}::int
    FROM (
      SELECT 1
      FROM post_experience_topics mapping
      WHERE mapping.topic_id = `.append(topicId).append(sql`
        AND EXISTS (
          SELECT 1
          FROM view_public_post_eligibility eligibility
          WHERE eligibility.post_id = mapping.post_id
            AND eligibility.post_type = 'experience'
        )
      LIMIT ${minimum}
    ) public_experiences
  )`)
}

export async function isTopicExperiencesIndexable(topicId: string): Promise<boolean> {
  const query = sql`/* isTopicExperiencesIndexable */ SELECT `
    .append(await topicExperienceIndexEligibility(sql`${topicId}::uuid`))
    .append(sql` AS eligible`)
  const { rows } = await read<{ eligible: boolean }>(query)
  return rows[0]?.eligible ?? false
}

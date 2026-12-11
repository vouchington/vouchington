import { read } from '@data-stores/psql'
import {
  getTopicExperienceIndexMinimum,
  topicExperienceInsightsConfig,
} from './insights-config.mts'

/** Eligibility expression for the outer topic row and configured indexing minimum. */
export const topicExperienceIndexEligibility = `(
    SELECT COUNT(*) = experience_indexing.minimum
    FROM (
      SELECT 1
      FROM post_experience_topics mapping
      WHERE mapping.topic_id = topics.id
        AND EXISTS (
          SELECT 1
          FROM view_public_post_eligibility eligibility
          WHERE eligibility.post_id = mapping.post_id
            AND eligibility.post_type = 'experience'
        )
      LIMIT experience_indexing.minimum
    ) public_experiences
  )`

export async function isTopicExperiencesIndexable(topicId: string): Promise<boolean> {
  await topicExperienceInsightsConfig.waitForInitialization()
  const { rows } = await read<{ eligible: boolean }>(
    `/* isTopicExperiencesIndexable */ SELECT ${topicExperienceIndexEligibility} AS eligible
     FROM (VALUES ($1::uuid)) AS topics(id)
     CROSS JOIN (VALUES ($2::int)) AS experience_indexing(minimum)`,
    [topicId, getTopicExperienceIndexMinimum()],
  )
  return rows[0]?.eligible ?? false
}

import { read } from '@data-stores/psql'
import {
  getTopicExperienceIndexMinimum,
  topicExperienceInsightsConfig,
} from './insights-config.mts'

/** Candidate select correlated to the outer topic row. Callers bound it by the indexing minimum. */
export const topicPublicExperienceCandidates = `SELECT 1
  FROM post_experience_topics mapping
  JOIN posts candidate ON candidate.id = mapping.post_id
  WHERE mapping.topic_id = topics.id
    AND candidate.post_type = 'experience'
    AND EXISTS (
      SELECT 1
      FROM view_public_post_eligibility eligibility
      WHERE eligibility.post_id = mapping.post_id
    )`

/**
 * The topic page's answer from its cached metrics, which count the same public experiences and are
 * evicted when one stops or starts being public. The live probe runs only without metrics, or when
 * the count stopped at a profile count cap below the indexing minimum.
 */
export async function isTopicExperiencesIndexableFromMetrics(
  topicId: string,
  metrics:
    | { count: { experiences: number }; count_capped?: { experiences: boolean } }
    | null
    | undefined,
): Promise<boolean> {
  await topicExperienceInsightsConfig.waitForInitialization()
  if (metrics && metrics.count.experiences >= getTopicExperienceIndexMinimum()) return true
  if (metrics?.count_capped?.experiences === false) return false
  return isTopicExperiencesIndexable(topicId)
}

export async function isTopicExperiencesIndexable(topicId: string): Promise<boolean> {
  await topicExperienceInsightsConfig.waitForInitialization()
  const { rows } = await read<{ eligible: boolean }>(
    `/* isTopicExperiencesIndexable */
     SELECT (SELECT COUNT(*) = $2::int FROM (
       ${topicPublicExperienceCandidates}
       LIMIT $2
     ) public_experiences) AS eligible
     FROM (VALUES ($1::uuid)) AS topics(id)`,
    [topicId, getTopicExperienceIndexMinimum()],
  )
  return rows[0]?.eligible ?? false
}

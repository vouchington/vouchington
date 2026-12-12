// no-mistakes-disable-file postgres-required-predicates: public experiences of any age qualify, and the topic_id index serves each partition.
// File-wide because the checker cannot attach a disable-next-line comment to the interpolated
// topicPublicExperienceCandidates fragment; keep this file to that one cross-partition read.
import { read } from '@data-stores/psql'
import {
  getTopicExperienceIndexMinimum,
  topicExperienceInsightsConfig,
} from './insights-config.mts'

/** Candidate select correlated to the outer topic row. Callers bound it by the indexing minimum. */
export const topicPublicExperienceCandidates = `SELECT 1
  FROM post_experience_topics mapping
  WHERE mapping.topic_id = topics.id
    AND EXISTS (
      SELECT 1
      FROM view_public_post_eligibility eligibility
      WHERE eligibility.post_id = mapping.post_id
        AND eligibility.post_type = 'experience'
    )`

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

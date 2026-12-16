import { read } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import type { Topic } from './types.mts'
import { buildTopicByAnyCandidates } from './get-candidates.mts'
export { buildTopicByAnyCandidates } from './get-candidates.mts'

import {
  mapTopicWithRedirect,
  type TopicWithRedirect,
  type TopicRedirectRow,
} from './get-with-redirect-mapping.mts'
export type { TopicWithRedirect } from './get-with-redirect-mapping.mts'

export async function getTopicBySlug(slug: string): Promise<Topic | null> {
  const { rows } = await read<Topic>(
    `/* getTopicBySlug */
    WITH candidates AS (
      SELECT t.id, 0 AS priority
      FROM topics t
      WHERE t.slug = $1
        AND t.deleted_at IS NULL
        AND t.merged_into_topic_id IS NULL

      UNION ALL

      SELECT source_topic.merged_into_topic_id AS id, 1 AS priority
      -- no-mistakes-disable-next-line postgres-required-predicates: Read merged sources to resolve merged-topic redirects to active destinations.
      FROM topics source_topic
      JOIN topics destination_topic ON destination_topic.id = source_topic.merged_into_topic_id
      WHERE source_topic.slug = $1
        AND source_topic.deleted_at IS NULL
        AND source_topic.merged_into_topic_id IS NOT NULL
        AND destination_topic.deleted_at IS NULL
        AND destination_topic.merged_into_topic_id IS NULL
    ),
    topic_data AS (
      SELECT id
      FROM candidates
      ORDER BY priority, id DESC
      LIMIT 1
    )
    SELECT view_topics.*
    FROM view_topics
    JOIN topic_data ON topic_data.id = view_topics.id
    LIMIT 1
  `,
    [slug.toLowerCase().trim()],
  )
  return rows[0] ?? null
}

export const getTopicByAnyWithRedirect = async (
  idOrSlug: string,
  options: QueryOptions = {},
): Promise<TopicWithRedirect | null> => {
  const { candidatesSql, values } = buildTopicByAnyCandidates(idOrSlug)
  const { rows } = await read(
    `/* getTopicByAny */
    WITH candidates AS (
      ${candidatesSql}
    ),
    topic_data AS (
      SELECT *
      FROM candidates
      ORDER BY priority, id DESC
      LIMIT 1
    )

    SELECT
      view_topics.*,
      topic_data.source_topic_id,
      topic_data.source_topic_slug,
      topic_data.source_topic_type
    FROM view_topics
    JOIN topic_data ON topic_data.id = view_topics.id
    LIMIT 1
  `,
    values,
    options,
  )
  const row = rows[0]
  if (!row) return null

  return mapTopicWithRedirect(row as TopicRedirectRow)
}

export const getTopicByAny = async (
  idOrSlug: string,
  options: QueryOptions = {},
): Promise<Topic | null> => {
  const result = await getTopicByAnyWithRedirect(idOrSlug, options)
  return result?.topic ?? null
}

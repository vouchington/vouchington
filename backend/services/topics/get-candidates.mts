import { isUUID, isSlug } from '@modules/utils'
import createError from 'http-errors'

/** Candidate lookup shared with claim reads that must resolve topic and claim in one statement. */
export function buildTopicByAnyCandidates(idOrSlug: string): {
  candidatesSql: string
  values: string[]
} {
  const trimmedInput = idOrSlug.trim()
  const normalizedInput = trimmedInput.toLowerCase()

  const values = [trimmedInput]
  let candidatesSql: string
  if (isUUID(trimmedInput)) {
    candidatesSql = `
      SELECT
        t.id,
        NULL::uuid AS source_topic_id,
        NULL::text AS source_topic_slug,
        NULL::text AS source_topic_type,
        0 AS priority
      FROM topics t
      WHERE t.id = $1
        AND t.deleted_at IS NULL
        AND t.merged_into_topic_id IS NULL

      UNION ALL

      SELECT
        source_topic.merged_into_topic_id AS id,
        source_topic.id AS source_topic_id,
        source_topic.slug AS source_topic_slug,
        source_topic.topic_type::text AS source_topic_type,
        1 AS priority
      FROM topics source_topic
      JOIN topics destination_topic ON destination_topic.id = source_topic.merged_into_topic_id
      WHERE source_topic.id = $1
        AND source_topic.deleted_at IS NULL
        AND source_topic.merged_into_topic_id IS NOT NULL
        AND destination_topic.deleted_at IS NULL
        AND destination_topic.merged_into_topic_id IS NULL
    `
  } else if (isSlug(normalizedInput)) {
    values[0] = normalizedInput
    candidatesSql = `
      SELECT
        t.id,
        NULL::uuid AS source_topic_id,
        NULL::text AS source_topic_slug,
        NULL::text AS source_topic_type,
        0 AS priority
      FROM topics t
      WHERE t.slug = $1
        AND t.deleted_at IS NULL
        AND t.merged_into_topic_id IS NULL

      UNION ALL

      SELECT
        source_topic.merged_into_topic_id AS id,
        source_topic.id AS source_topic_id,
        source_topic.slug AS source_topic_slug,
        source_topic.topic_type::text AS source_topic_type,
        1 AS priority
      FROM topics source_topic
      JOIN topics destination_topic ON destination_topic.id = source_topic.merged_into_topic_id
      WHERE source_topic.slug = $1
        AND source_topic.deleted_at IS NULL
        AND source_topic.merged_into_topic_id IS NOT NULL
        AND destination_topic.deleted_at IS NULL
        AND destination_topic.merged_into_topic_id IS NULL

      UNION ALL

      SELECT
        ta.topic_id AS id,
        NULL::uuid AS source_topic_id,
        NULL::text AS source_topic_slug,
        NULL::text AS source_topic_type,
        2 AS priority
      FROM topic_aliases ta
      JOIN topics t ON t.id = ta.topic_id
      WHERE ta.alias = $1
        AND t.deleted_at IS NULL

      UNION ALL

      SELECT
        COALESCE(t.merged_into_topic_id, t.id) AS id,
        NULL::uuid AS source_topic_id,
        NULL::text AS source_topic_slug,
        NULL::text AS source_topic_type,
        3 AS priority
      FROM topics t
      LEFT JOIN topics destination_topic ON destination_topic.id = t.merged_into_topic_id
      WHERE LOWER(t.name) = $1
        AND t.deleted_at IS NULL
        AND (
          t.merged_into_topic_id IS NULL
          OR (
            destination_topic.deleted_at IS NULL
            AND destination_topic.merged_into_topic_id IS NULL
          )
        )
    `
  } else if (normalizedInput) {
    // Topic names are unique case-insensitively, so a lowercased name is the last identifier form.
    values[0] = normalizedInput
    candidatesSql = `
      SELECT
        COALESCE(t.merged_into_topic_id, t.id) AS id,
        NULL::uuid AS source_topic_id,
        NULL::text AS source_topic_slug,
        NULL::text AS source_topic_type,
        3 AS priority
      FROM topics t
      LEFT JOIN topics destination_topic ON destination_topic.id = t.merged_into_topic_id
      WHERE LOWER(t.name) = $1
        AND t.deleted_at IS NULL
        AND (
          t.merged_into_topic_id IS NULL
          OR (
            destination_topic.deleted_at IS NULL
            AND destination_topic.merged_into_topic_id IS NULL
          )
        )
    `
  } else {
    throw createError(422, `Invalid topic identifier: ${idOrSlug}`)
  }

  return { candidatesSql, values }
}

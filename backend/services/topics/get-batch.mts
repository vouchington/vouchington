import { read } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import { isUUID } from '@modules/utils'
import {
  queryOrderedIdentifierBatch,
  scatterOrderedRows,
  type NormalizedBatchIdentifier,
  type OrderedBatchPartition,
} from '@services/batch-lookup'
import type { Topic } from './types.mts'
import createError from 'http-errors'

const topicAnyBatchPartitions: readonly OrderedBatchPartition<'id' | 'slug'>[] = [
  { cteName: 'input_data', sqlType: 'uuid', type: 'id' },
  { cteName: 'slug_input_data', sqlType: 'text', type: 'slug' },
]

export const getTopicsByAnyBatch = async (
  idsOrSlugs: string[],
  options: QueryOptions = {},
): Promise<Array<Topic | null | undefined>> =>
  queryOrderedIdentifierBatch<Topic, 'id' | 'slug', QueryOptions>(idsOrSlugs, options, {
    normalize: normalizeTopicBatchIdentifier,
    partitions: topicAnyBatchPartitions,
    statementBody: topicAnyBatchStatementBody,
    readRows: readTopicAnyBatchRows,
  })

export const getTopicsBySlugBatch = async (
  slugs: string[],
  options: QueryOptions = {},
): Promise<Array<Topic | null | undefined>> => {
  if (slugs.length === 0) {
    return []
  }

  const normalizedSlugs = slugs.map(slug => slug.toLowerCase().trim())
  const inputOrder = slugs.map((_, index) => index)

  const { rows } = await read<Topic & { input_order: number }>(
    `/* getTopicsBySlugBatch */
    WITH input_data AS (
      SELECT unnest($1::text[]) AS input_value,
             unnest($2::int[]) AS input_order
    ),
    candidates AS (
      SELECT t.id, input_data.input_order
      FROM topics t
      JOIN input_data ON t.slug = input_data.input_value
      WHERE t.deleted_at IS NULL
        AND t.merged_into_topic_id IS NULL

      UNION ALL

      SELECT source_topic.merged_into_topic_id AS id, input_data.input_order
      -- no-mistakes-disable-next-line postgres-required-predicates: Read merged sources to resolve merged-topic redirects to active destinations.
      FROM topics source_topic
      JOIN topics destination_topic ON destination_topic.id = source_topic.merged_into_topic_id
      JOIN input_data ON source_topic.slug = input_data.input_value
      WHERE source_topic.deleted_at IS NULL
        AND source_topic.merged_into_topic_id IS NOT NULL
        AND destination_topic.deleted_at IS NULL
        AND destination_topic.merged_into_topic_id IS NULL
    ),
    topic_data AS (
      SELECT id, input_order
      FROM candidates
    )
    SELECT vt.*, topic_data.input_order
    FROM view_topics vt
    JOIN topic_data ON topic_data.id = vt.id
    ORDER BY topic_data.input_order
  `,
    [normalizedSlugs, inputOrder],
    options,
  )

  return scatterOrderedRows(slugs.length, rows, row => {
    const { input_order: _input_order, ...topicData } = row
    return topicData as Topic
  })
}

function normalizeTopicBatchIdentifier(
  input: string,
): Omit<NormalizedBatchIdentifier<'id' | 'slug'>, 'index'> {
  const trimmed = input.trim()
  const normalized = trimmed.toLowerCase()

  if (isUUID(trimmed)) {
    return { value: trimmed, type: 'id' }
  }
  // Topic names are unique case-insensitively, so any other non-empty text is a lowercased name key.
  if (normalized) {
    return { value: normalized, type: 'slug' }
  }
  throw createError(422, `Invalid topic identifier: ${input}`)
}

function topicAnyBatchStatementBody(inputCtes: string): string {
  return `${inputCtes},
    id_lookups AS (
      SELECT COALESCE(t.merged_into_topic_id, t.id) AS id, input_data.input_order
      FROM topics t
      LEFT JOIN topics destination_topic ON destination_topic.id = t.merged_into_topic_id
      JOIN input_data ON t.id = input_data.input_value
      WHERE t.deleted_at IS NULL
        AND (
          t.merged_into_topic_id IS NULL
          OR (
            destination_topic.deleted_at IS NULL
            AND destination_topic.merged_into_topic_id IS NULL
          )
        )
    ),
    slug_candidates AS (
      SELECT COALESCE(t.merged_into_topic_id, t.id) AS id, slug_input_data.input_order,
        CASE WHEN t.merged_into_topic_id IS NULL THEN 0 ELSE 1 END AS priority, t.id AS source_id
      FROM topics t
      JOIN slug_input_data ON t.slug = slug_input_data.input_value
      UNION ALL
      SELECT COALESCE(t.merged_into_topic_id, t.id), slug_input_data.input_order, 2, t.id
      FROM topic_aliases ta
      JOIN topics t ON t.id = ta.topic_id
      JOIN slug_input_data ON ta.alias = slug_input_data.input_value
      UNION ALL
      SELECT COALESCE(t.merged_into_topic_id, t.id), slug_input_data.input_order, 3, t.id
      FROM topics t
      JOIN slug_input_data ON LOWER(t.name) = slug_input_data.input_value
    ),
    slug_lookups AS (
      SELECT DISTINCT ON (candidate.input_order) candidate.id, candidate.input_order
      FROM slug_candidates candidate
      JOIN topics t ON t.id = candidate.source_id
      LEFT JOIN topics destination_topic ON destination_topic.id = t.merged_into_topic_id
      WHERE t.deleted_at IS NULL
        AND (
          t.merged_into_topic_id IS NULL
          OR (
            destination_topic.deleted_at IS NULL
            AND destination_topic.merged_into_topic_id IS NULL
          )
        )
      ORDER BY candidate.input_order, candidate.priority, candidate.source_id
    ),
    combined_ids AS (
      SELECT id, input_order FROM id_lookups
      UNION
      SELECT id, input_order FROM slug_lookups
    )
    SELECT vt.*, ci.input_order
    FROM view_topics vt
    JOIN combined_ids ci ON ci.id = vt.id
    ORDER BY ci.input_order
  `
}

async function readTopicAnyBatchRows(
  statementBody: string,
  values: unknown[],
  options: QueryOptions,
): Promise<ReadonlyArray<Topic & { input_order: number }>> {
  const statement = `/* getTopicsByAnyBatch */
    WITH ${statementBody}`
  const { rows } = await read<Topic & { input_order: number }>(statement, values, options)
  return rows
}

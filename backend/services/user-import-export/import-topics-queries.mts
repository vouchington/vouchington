import { createSlugFromTitle } from '@modules/utils'
import { read, write, type QueryExecutor } from '@data-stores/psql'
import { resolveTopics } from '@services/entity-references/resolve-topic'
import sql from 'sql-template-strings'

export type PreparedTopicInput = {
  index: number
  rawName: string
  name: string
  slug: string
  error?: string
}

export type TopicImportAudit = {
  index: number
  inputValue: string
  topicId?: string
  recommendationPostId?: string
}

export function prepareTopicInput(rawName: string, index: number): PreparedTopicInput {
  const name = rawName.trim()
  if (!name) {
    return { index, rawName, name, slug: '', error: 'Topic name is empty' }
  }

  const slug = createSlugFromTitle(name)
  if (!slug) {
    return { index, rawName, name, slug, error: 'Could not derive a valid slug from name' }
  }
  return { index, rawName, name, slug }
}

/**
 * Topic import keeps matching an existing topic by name. Each input resolves through the slug it
 * derives to (the shared resolver: slug, merged-source slug, alias), and the inputs that matched
 * nothing match an exact case-insensitive name in one more statement, following a merge to its
 * destination.
 */
export async function findTopicsBySlugOrName(
  inputs: PreparedTopicInput[],
): Promise<Map<number, string>> {
  if (inputs.length === 0) return new Map()
  const topics = await resolveTopics(inputs.map(input => input.slug))
  const found = new Map(
    inputs.flatMap((input, index) => {
      const topic = topics[index]
      return topic ? [[input.index, topic.id] as const] : []
    }),
  )
  const unmatched = inputs.filter(input => !found.has(input.index) && !input.error)
  if (unmatched.length === 0) return found
  const byName = await findTopicIdsByName(unmatched.map(input => input.name))
  for (const [position, input] of unmatched.entries()) {
    const id = byName.get(position)
    if (id) found.set(input.index, id)
  }
  return found
}

/** Live topic ids by exact case-insensitive name, keyed by position in `names`. */
async function findTopicIdsByName(names: readonly string[]): Promise<Map<number, string>> {
  const { rows } = await read<{ input_order: number; id: string }>(
    `/* findTopicIdsByName */
    SELECT input.input_order, hit.id
    FROM unnest($1::text[], $2::int[]) AS input(name, input_order)
    JOIN LATERAL (
      SELECT COALESCE(t.merged_into_topic_id, t.id) AS id
      FROM topics t
      LEFT JOIN topics dest ON dest.id = t.merged_into_topic_id
      WHERE LOWER(t.name) = input.name AND t.deleted_at IS NULL
        AND (t.merged_into_topic_id IS NULL
          OR (dest.deleted_at IS NULL AND dest.merged_into_topic_id IS NULL))
      ORDER BY t.id
      LIMIT 1
    ) hit ON TRUE`,
    [names.map(name => name.toLowerCase()), names.map((_name, index) => index)],
  )
  return new Map(rows.map(row => [row.input_order, row.id]))
}

export async function recordTopicImportRequests(
  userId: string,
  audits: TopicImportAudit[],
  query: QueryExecutor = write,
): Promise<void> {
  if (audits.length === 0) return
  await query(
    sql`/* recordTopicImportRequest */
      INSERT INTO user_import_requests (
        user_id,
        entity_type,
        topic_id,
        topic_recommendation_post_id,
        followed_at,
        input_value
      )
      SELECT
        ${userId}::uuid AS user_id,
        'topic',
        input.topic_id,
        input.recommendation_post_id,
        CASE WHEN input.topic_id IS NOT NULL THEN CURRENT_TIMESTAMP END,
        input.input_value
      FROM unnest(
        ${audits.map(audit => audit.topicId ?? null)}::uuid[],
        ${audits.map(audit => audit.recommendationPostId ?? null)}::uuid[],
        ${audits.map(audit => audit.inputValue)}::text[]
      ) AS input(topic_id, recommendation_post_id, input_value)
      ORDER BY user_id ASC NULLS LAST, input.recommendation_post_id ASC NULLS LAST
      ON CONFLICT (user_id, topic_recommendation_post_id)
        WHERE topic_recommendation_post_id IS NOT NULL
      DO NOTHING
    `,
  )
}

import { read, type QueryOptions } from '@data-stores/psql'

export const getTopicAliasRecords = async (
  topicId: string,
  options: QueryOptions & { limit?: number; after?: string } = {},
): Promise<{
  results: Array<{ id: string; alias: string; topic_id: string }>
  hasNextPage: boolean
}> => {
  const limit = Math.max(1, Math.min(100, options.limit ?? 25))
  const values: (string | number)[] = []
  const filters = [`topic_id = $${values.push(topicId)}`]
  if (options.after) {
    filters.push(`alias > $${values.push(options.after)}`)
  }

  // Keep the limit as an execution parameter so custom plans can use the ordered alias index.
  const query = `/* getTopicAliasRecords */
    SELECT id, alias, topic_id
    FROM topic_aliases
    WHERE ${filters.join(' AND ')}
    ORDER BY alias
    LIMIT (SELECT $${values.push(limit + 1)}::bigint)
  `

  const { rows } = await read<{ id: string; alias: string; topic_id: string }>(
    query,
    values,
    options,
  )
  const hasNextPage = rows.length > limit
  const results = rows.slice(0, limit)
  return { results, hasNextPage }
}

export async function getTopicAliasRecordByValue(
  topicId: string,
  alias: string,
): Promise<{ id: string; alias: string; topic_id: string } | undefined> {
  const { rows } = await read<{ id: string; alias: string; topic_id: string }>(
    `/* getTopicAliasRecordByValue */
      SELECT id, alias, topic_id
      FROM topic_aliases
      WHERE alias = LOWER($2)
        AND (topic_id = $1 OR unlink_topic_id = $1)
      LIMIT 1`,
    [topicId, alias],
  )
  return rows[0]
}

export async function getTopicAliasIdByKey(key: string): Promise<string | undefined> {
  const { rows } = await read<{ id: string }>(
    `/* getTopicAliasIdByKey */ SELECT id FROM topic_aliases WHERE alias = $1`,
    [key],
    { readOnly: false },
  )
  return rows[0]?.id
}

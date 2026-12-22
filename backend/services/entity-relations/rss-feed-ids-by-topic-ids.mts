import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'

export async function findRssFeedIdsByTopicIds(topicIds: string[]): Promise<string[]> {
  if (topicIds.length === 0) return []
  const { rows } = await read(sql`/* findRssFeedIdsByTopicIds */
    SELECT id
    FROM rss_feeds
    WHERE topic_id = ANY(${topicIds})
      AND deleted_at IS NULL
  `)
  return rows.map(row => row.id as string)
}

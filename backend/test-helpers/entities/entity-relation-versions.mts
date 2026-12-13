import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'

export async function getRssFeedItemTopicAliasVersion(
  rssFeedItemId: string,
  aliasId: string,
): Promise<string | null> {
  const { rows } = await read<{ row_version: string }>(sql`/* getRssFeedItemTopicAliasVersion */
    SELECT xmin::text AS row_version FROM relation__rss_feed_item__category__topic_alias
    WHERE subject_id = ${rssFeedItemId} AND object_id = ${aliasId}`)
  return rows[0]?.row_version ?? null
}

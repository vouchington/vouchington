import { read } from '@data-stores/psql'

export async function readStateExists(
  userId: string,
  type: 'rss_feed_item' | 'post',
  entityId: string,
): Promise<boolean> {
  if (type !== 'post' && type !== 'rss_feed_item') throw new Error('Invalid read state type')
  const { rows } = await read(
    `/* testReadBookmarks */ SELECT 1 FROM relation__user__read__${type}
      WHERE subject_id = $1 AND object_id = $2 AND deleted_at IS NULL`,
    [userId, entityId],
  )
  return rows.length > 0
}

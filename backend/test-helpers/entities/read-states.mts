import { read } from '@data-stores/psql'
import type { ReadStateEntityType } from '@voucha/types/entities/read-state'

export async function readStateExists(
  userId: string,
  type: ReadStateEntityType,
  entityId: string,
): Promise<boolean> {
  const { rows } = await read(
    type === 'post'
      ? '/* testReadStates */ SELECT 1 FROM post_read_states WHERE user_id = $1 AND post_id = $2'
      : '/* testReadStates */ SELECT 1 FROM rss_feed_item_read_states WHERE user_id = $1 AND rss_feed_item_id = $2',
    [userId, entityId],
  )
  return rows.length > 0
}

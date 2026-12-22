import { read } from '@data-stores/psql'
import type { ReadStateEntityType } from '@voucha/types/entities/read-state'

export async function readStateExists(
  userId: string,
  type: ReadStateEntityType,
  entityId: string,
): Promise<boolean> {
  if (type !== 'post' && type !== 'rss_feed_item') throw new Error('Invalid read state type')
  const { rows } = await read(
    `/* testReadStates */ SELECT 1 FROM ${type}_read_states WHERE user_id = $1 AND ${type}_id = $2`,
    [userId, entityId],
  )
  return rows.length > 0
}

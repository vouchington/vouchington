import { write } from '@data-stores/psql'
import assert from 'http-assert'
import { getListItemStorageConfig } from './catalog.mts'
import type { ListItemType } from './types.mts'

export async function removeListItem(
  listId: string,
  itemType: ListItemType,
  entityId: string,
): Promise<void> {
  const { table } = getListItemStorageConfig(itemType)

  const { rows } = await write(
    table === 'user_list_posts'
      ? `/* removeListItem */
    UPDATE user_list_posts
    SET removed_at = NOW()
    WHERE user_list_id = $1
      AND post_id = $2
      AND removed_at IS NULL
    RETURNING id
    `
      : `/* removeListItem */
    UPDATE user_list_rss_feed_items
    SET removed_at = NOW()
    WHERE user_list_id = $1
      AND rss_feed_item_id = $2
      AND removed_at IS NULL
    RETURNING id
    `,
    [listId, entityId],
  )
  assert(rows.length > 0, 404, 'List item not found')
}

import type { ListItem, ListItemType } from './types.mts'
import assert from 'node:assert/strict'
import { generateExcerpt } from '@vouchington/utils/format'
import type { PostType } from '@voucha/types/entities/post'

// Both list queries already join the root. Enrich only the visible, hydrated
// replies, without changing cached posts or adding rows to either response.
export function withListCommentRoots<T extends { post_type: PostType }>(
  posts: Record<string, T>,
  items: { entity_id: string; root_post_type?: PostType }[],
): Record<string, T & { root_post_type?: PostType }> {
  const roots = new Map(items.map(item => [item.entity_id, item.root_post_type]))
  return Object.fromEntries(
    Object.entries(posts).map(([id, post]) => {
      const root_post_type = roots.get(id)
      return [
        id,
        post.post_type === 'comment' && root_post_type ? { ...post, root_post_type } : post,
      ]
    }),
  )
}

export function rowToListItem(row: Record<string, unknown>, itemType: ListItemType): ListItem {
  const entityLabel = row.entity_label
  assert(
    entityLabel === null || typeof entityLabel === 'string',
    'List item has an invalid entity label',
  )
  return {
    __entity_type: 'list_item',
    id: row.id as string,
    list_id: row.list_id as string,
    item_type: itemType,
    entity_id: row.entity_id as string,
    order_index: (row.order_index as number) ?? 0,
    created_at: row.created_at as Date,
    media_type: (row.media_type as string | null) ?? null,
    entity_label: entityLabel ?? excerpt(row.label_markdown) ?? excerpt(row.label_summary),
    ...(typeof row.is_read === 'boolean' && { is_read: row.is_read }),
  }
}

function excerpt(value: unknown): string | null {
  if (typeof value !== 'string' || value.trim() === '') return null
  return generateExcerpt(value, 80) || null
}

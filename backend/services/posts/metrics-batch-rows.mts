import { isUUID, isSlug } from '@modules/utils'
import { toCappedCount } from '@services/users/profile-count-cap'
import type { PostMetrics } from './types.mts'
import createError from 'http-errors'

export type NormalizedPostInput = { value: string; isId: boolean; index: number }

export type PostMetricsRow = {
  id: string
  input_order: number
  count__descendants: string
  count__children: string
  descendants_truncated: boolean
  children_truncated: boolean
  updated_at: Date
  bookmarks__follow: string
  bookmarks__save: string
}

export function normalizePostInputs(idsOrSlugs: string[]): NormalizedPostInput[] {
  return idsOrSlugs.map((input, index) => {
    const trimmed = input.trim()
    const normalized = trimmed.toLowerCase()

    if (isUUID(trimmed)) {
      return { value: trimmed, isId: true, index }
    } else if (isSlug(normalized)) {
      return { value: normalized, isId: false, index }
    }
    throw createError(422, `Invalid post identifier: ${input}`)
  })
}

export function toPostMetrics(row: PostMetricsRow, cap: number): PostMetrics {
  const follow = toCappedCount(row.bookmarks__follow, cap)
  const save = toCappedCount(row.bookmarks__save, cap)

  return {
    __entity_type: 'post_metrics',
    id: row.id,
    count: {
      descendants: toCappedCount(row.count__descendants, cap).count,
      children: toCappedCount(row.count__children, cap).count,
    },
    count_capped: {
      descendants: row.descendants_truncated,
      children: row.children_truncated,
    },
    updated_at: row.updated_at,
    bookmarks: { follow: follow.count, save: save.count },
    bookmarks_capped: { follow: follow.capped, save: save.capped },
  }
}

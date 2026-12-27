import { decodeUuidCursor, isNameCursor, isScoreCursor } from '@modules/pagination'
import type { CommunitySortMode } from '../search-types.mts'

export type CommunitySearchCursor = {
  tier?: number
  cursorName?: string
  cursorId?: string
  cursorScore?: number
}

function rankedCursor<T extends { id: string }>(guard: (value: unknown) => value is T) {
  return (value: unknown): value is T & { tier: number } => {
    if (!value || typeof value !== 'object' || !('tier' in value)) return false
    const { tier, ...rest } = value
    return (tier === 0 || tier === 1 || tier === 2) && guard(rest)
  }
}

export function parseCommunitySearchCursor(
  after: string | undefined,
  sort: CommunitySortMode,
  ranked: boolean,
): CommunitySearchCursor {
  if (!after) return {}
  const message = 'Invalid cursor format'
  if (ranked) {
    const cursor = decodeUuidCursor(
      after,
      rankedCursor<{ id: string; name: string } | { id: string; score: number }>(
        sort === 'name' ? isNameCursor : isScoreCursor,
      ),
      message,
    )
    return 'name' in cursor
      ? { tier: cursor.tier, cursorName: cursor.name, cursorId: cursor.id }
      : { tier: cursor.tier, cursorScore: cursor.score, cursorId: cursor.id }
  }
  if (sort === 'name') {
    const cursor = decodeUuidCursor(after, isNameCursor, message)
    return { cursorName: cursor.name, cursorId: cursor.id }
  }
  const cursor = decodeUuidCursor(after, isScoreCursor, message)
  return { cursorScore: cursor.score, cursorId: cursor.id }
}

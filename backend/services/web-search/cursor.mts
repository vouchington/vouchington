import { createHash } from 'node:crypto'
import assert from 'http-assert'
import { decodeUuidCursor, encodeCursor, hasExactKeys } from '@modules/pagination'

/**
 * Content matches page by rank then URL id; URL-only matches follow them by URL id.
 * In trusted mode `trust` comes before both; in relevance order it is always 0.
 */
export type WebSearchCursor = { trust: number } & (
  | { tier: 'content'; score: number; id: string }
  | { tier: 'url'; id: string }
)

type ContentCursor = { trust: number; score: number; id: string; scope: string }
type UrlCursor = { trust: number; tier: 1; id: string; scope: string }

const INVALID_CURSOR = 'Invalid web search cursor'

export function getWebSearchCursorScope(query: string, sort = 'relevance'): string {
  const scope = {
    resource: 'web-search',
    sort,
    order: 'content:rank-desc,id-desc;url:id-desc',
    query,
  }
  return createHash('sha256').update(JSON.stringify(scope)).digest('hex')
}

export function encodeWebSearchCursor(cursor: WebSearchCursor, scope: string): string {
  return encodeCursor(
    cursor.tier === 'content'
      ? { trust: cursor.trust, score: cursor.score, id: cursor.id, scope }
      : { trust: cursor.trust, tier: 1, id: cursor.id, scope },
  )
}

export function decodeWebSearchCursor(after: string, scope: string): WebSearchCursor {
  const cursor = decodeUuidCursor(after, isWebSearchCursor, INVALID_CURSOR)
  assert(cursor.scope === scope, 400, INVALID_CURSOR)
  return 'score' in cursor
    ? { trust: cursor.trust, tier: 'content', score: cursor.score, id: cursor.id }
    : { trust: cursor.trust, tier: 'url', id: cursor.id }
}

function isWebSearchCursor(value: unknown): value is ContentCursor | UrlCursor {
  if (!value || typeof value !== 'object' || !('trust' in value) || !Number.isFinite(value.trust))
    return false
  if (hasExactKeys(value, ['trust', 'score', 'id', 'scope'])) {
    const { score, id, scope } = value as Record<string, unknown>
    return Number.isFinite(score) && typeof id === 'string' && typeof scope === 'string'
  }
  if (!hasExactKeys(value, ['trust', 'tier', 'id', 'scope'])) return false
  const { tier, id, scope } = value as Record<string, unknown>
  return tier === 1 && typeof id === 'string' && typeof scope === 'string'
}

/** Links from members page by newest activity (microseconds), then URL id; `most_vouched` puts `count` first. */
export type CommunityLinksCursor = { count: number; activity: string; id: string }

export function getCommunityLinksCursorScope(
  scope: string,
  query: string,
  sort = 'recent',
): string {
  const parts = { resource: 'web-search', sort, order: 'activity-desc,id-desc', scope, query }
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}

export function encodeCommunityLinksCursor(cursor: CommunityLinksCursor, scope: string): string {
  return encodeCursor({ count: cursor.count, activity: cursor.activity, id: cursor.id, scope })
}

export function decodeCommunityLinksCursor(after: string, scope: string): CommunityLinksCursor {
  const cursor = decodeUuidCursor(after, isCommunityLinksCursor, INVALID_CURSOR)
  assert(cursor.scope === scope, 400, INVALID_CURSOR)
  return { count: cursor.count, activity: cursor.activity, id: cursor.id }
}

function isCommunityLinksCursor(value: unknown): value is CommunityLinksCursor & { scope: string } {
  if (!hasExactKeys(value, ['count', 'activity', 'id', 'scope'])) return false
  const { count, activity, id, scope } = value as Record<string, unknown>
  return (
    Number.isSafeInteger(count) &&
    typeof activity === 'string' &&
    /^\d{1,17}$/.test(activity) &&
    typeof id === 'string' &&
    typeof scope === 'string'
  )
}

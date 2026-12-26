import { canonicalEntityId } from '@services/entity-references'

/**
 * Undefined keeps text search. Null is a URL miss and must never become an unfiltered list. The
 * lookup is cached, and a URL on a hidden or blocked hostname is a miss, as in `?url=`.
 */
export async function resolvePastedUrl(
  raw: unknown,
  options: { text_search_query?: string; semantic_search_query?: string },
) {
  if (options.semantic_search_query) return undefined
  if (typeof raw !== 'string' || raw.trim() !== options.text_search_query?.trim()) return undefined
  const href = raw.trim()
  if (!/^https?:\/\/\S+$/iu.test(href) || href.includes('\0') || !URL.canParse(href))
    return undefined
  const id = await canonicalEntityId('url', href)
  return id ? { pasted_url_id: id, text_search_query: undefined } : null
}

import sql from 'sql-template-strings'
import { getCanonicalUrlsByAnyBatch } from './get-canonical-batch.mts'

/** Undefined keeps text search. Null is a URL miss and must never become an unfiltered list. */
export async function resolvePastedUrl(
  raw: unknown,
  options: { text_search_query?: string; semantic_search_query?: string },
) {
  if (options.semantic_search_query) return undefined
  if (typeof raw !== 'string' || raw.trim() !== options.text_search_query?.trim()) return undefined
  const href = raw.trim()
  if (!/^https?:\/\/\S+$/iu.test(href) || href.includes('\0') || !URL.canParse(href))
    return undefined
  const [stored] = await getCanonicalUrlsByAnyBatch([href])
  return stored ? { pasted_url_id: stored.id, text_search_query: undefined } : null
}

// Items can retain the original address even after a redirect is discovered.
// Canonical pointers always terminate in one hop.
export function matchingUrls(id: string) {
  return sql`WITH destination AS (
    SELECT COALESCE(canonical_url_id, id) AS id FROM urls WHERE id = ${id}::uuid
  )
  SELECT id FROM destination
  UNION ALL
  SELECT urls.id FROM urls JOIN destination ON urls.canonical_url_id = destination.id`
}

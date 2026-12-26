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
function matchingUrls(id: string) {
  return sql`WITH destination AS (
    SELECT COALESCE(canonical_url_id, id) AS id FROM urls WHERE id = ${id}::uuid
  )
  SELECT id FROM destination
  UNION ALL
  SELECT urls.id FROM urls JOIN destination ON urls.canonical_url_id = destination.id`
}

export function pastedNewsFilter(id: string) {
  return sql`rss_feed_items.url_id = ANY(ARRAY(`.append(matchingUrls(id)).append(sql`))`)
}

export function pastedPostFilter(id: string) {
  return sql`posts.id = ANY(ARRAY(
    WITH matching_urls AS (`.append(matchingUrls(id)).append(sql`)
    SELECT link.id FROM posts link
    WHERE link.post_type = 'link' AND link.deleted_at IS NULL
      AND link.url_id = ANY(ARRAY(SELECT id FROM matching_urls))
    UNION ALL
    SELECT subject_id FROM relation__post__related__url
    WHERE object_id = ANY(ARRAY(SELECT id FROM matching_urls))
      AND deleted_at IS NULL AND votes_score_net > 0
  ))`)
}

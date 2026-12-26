import sql from 'sql-template-strings'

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

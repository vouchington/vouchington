import sql from 'sql-template-strings'
import { getSearchSetting } from './config.mts'
import type { WebSearchQueryParams } from './query-types.mts'
import { addressFilters } from './site-filter.mts'

// Only discovery uses the newest vouches. Score all addresses of each matched page,
// including older vouches, before applying the cursor.
export function trustedPage(params: WebSearchQueryParams) {
  const id = params.contentId ?? params.urlCursorId
  return sql`
   ORDER BY urls.id DESC
   LIMIT ${params.chunkCap}
 ), suspended AS (
   SELECT user_id FROM user_suspensions WHERE lifted_at IS NULL
 ), recent AS (
   SELECT subject_id, object_id, created_at
   FROM relation__user__vouch__url
   WHERE deleted_at IS NULL
   ORDER BY created_at DESC, object_id DESC, subject_id DESC
   LIMIT ${getSearchSetting('vouch_scan_cap')}
 ), recent_pages AS (
   SELECT COALESCE(a.canonical_url_id, a.id) AS page_id, MAX(v.created_at) AS latest
   FROM recent v
   JOIN urls a ON a.id=v.object_id
   JOIN users voucher ON voucher.id=v.subject_id
   WHERE voucher.deleted_at IS NULL
     AND voucher.id NOT IN (SELECT user_id FROM suspended)
   GROUP BY 1
 ), recent_addresses AS (
   SELECT page_id AS url_id, latest FROM recent_pages
   UNION ALL
   SELECT a.id, r.latest FROM recent_pages r JOIN urls a ON a.canonical_url_id=r.page_id
 ), vouched_match AS (
   SELECT urls.id AS url_id
   FROM recent_addresses r
   JOIN urls ON urls.id=r.url_id`.append(addressFilters(params)).append(sql`
   ORDER BY r.latest DESC, urls.id DESC
   LIMIT ${params.chunkCap}
 ), addresses AS (
   SELECT url_id FROM url_match
   UNION SELECT url_id FROM vouched_match
 ), matches AS (
   SELECT url_id, rank, chunk_markdown FROM content
   UNION ALL SELECT url_id,NULL::float4,NULL::text FROM addresses
 ), pages AS (
   SELECT m.url_id, m.rank, m.chunk_markdown, page.hostname_id,
     COALESCE(page.canonical_url_id, page.id) AS page_id
   FROM matches m JOIN urls page ON page.id=m.url_id
 ), roots AS (
   SELECT DISTINCT page_id FROM pages
 ), targets AS (
   SELECT page_id, page_id AS address_id FROM roots
   UNION ALL
   SELECT roots.page_id, a.id FROM roots JOIN urls a ON a.canonical_url_id=roots.page_id
 ), endorsements AS (
   SELECT t.page_id, v.subject_id FROM targets t
   JOIN relation__user__vouch__url v ON v.object_id=t.address_id AND v.deleted_at IS NULL
 ), people AS (
   SELECT DISTINCT subject_id FROM endorsements
 ), eligible AS MATERIALIZED (
   SELECT u.id FROM people p JOIN users u ON u.id=p.subject_id
   WHERE u.deleted_at IS NULL AND u.id NOT IN (SELECT user_id FROM suspended)
 ), counts AS MATERIALIZED (
   SELECT e.page_id, COUNT(DISTINCT e.subject_id) AS n FROM endorsements e
   JOIN eligible ON eligible.id=e.subject_id
   GROUP BY e.page_id
 ), scored AS (
   SELECT m.url_id, m.rank, m.chunk_markdown, m.rank IS NULL AS rank_is_null,
     host.votes_score_net * ${getSearchSetting('site_weight')}::float8 +
     ${getSearchSetting('vouch_weight')}::float8 * COALESCE(counts.n,0) AS trust
   FROM pages m JOIN url_hostnames host ON host.id=m.hostname_id
   LEFT JOIN counts ON counts.page_id=m.page_id
 ), merged AS (
   SELECT url_id, rank, chunk_markdown, rank_is_null, trust FROM scored
   WHERE ${id}::uuid IS NULL OR (trust,COALESCE(rank,-1::float4),url_id)
      < (${params.trust}::float8,${params.contentScore ?? -1}::float4,${id}::uuid)
   ORDER BY trust DESC, rank DESC NULLS LAST,url_id DESC
   LIMIT ${params.fetchLimit}
 )`)
}

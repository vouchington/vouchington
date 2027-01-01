import sql from 'sql-template-strings'
import { getSearchSetting } from './config.mts'
import { siteFilterSql } from './site-filter.mts'

export type WebSearchQueryParams = {
  trusted: boolean
  trust: number | null
  query: string
  /** Null lists every URL of the site. */
  likeQuery: string | null
  /** `reversed_hostname` of the site filter; null searches every site. */
  reversedSite: string | null
  recentCrawlCutoffId: string
  /** Matching chunks ranked before the best chunk per URL is chosen. */
  chunkCap: number
  /** Page size plus the has-more probe row. */
  fetchLimit: number
  /** Resume after this content row; null starts at the first content row. */
  contentScore: number | null
  contentId: string | null
  /** A URL-tier cursor skips content, which precedes every URL-only match. */
  skipContent: boolean
  urlCursorId: string | null
}

/**
 * Content matches come from the top `chunkCap` chunks by rank, then the best chunk per URL.
 * URL-only matches follow them and exclude URLs already matched through that capped set.
 */
export function buildWebSearchQuery(params: WebSearchQueryParams) {
  const { recentCrawlCutoffId, chunkCap, fetchLimit } = params
  return sql`/* searchWeb */
    WITH q AS (
      SELECT websearch_to_tsquery('voucha_english', ${params.query}) AS tsq
    ),
    ranked_chunks AS (
      SELECT
        crawls.url_id,
        crawl_chunks.crawl_id,
        crawl_chunks.order_index,
        ts_rank(crawl_chunks.search_vector, q.tsq) AS rank,
        crawl_chunks.markdown AS chunk_markdown
      FROM crawl_chunks
      CROSS JOIN q
      JOIN crawls ON crawls.id = crawl_chunks.crawl_id
      JOIN urls ON urls.id = crawls.url_id
      JOIN url_hostnames ON url_hostnames.id = urls.hostname_id
      WHERE NOT url_hostnames.is_blocked
        AND url_hostnames.is_crawlable`
    .append(siteFilterSql(params.reversedSite))
    .append(sql`
        AND crawls.embeddings_generated_at IS NOT NULL
        AND crawls.response_status_code = 200
        AND crawls.completed_at IS NOT NULL
        AND crawls.network_error IS NULL
        AND crawls.id >= ${recentCrawlCutoffId}
        AND crawl_chunks.search_vector @@ q.tsq
        AND querytree(q.tsq) NOT IN ('', 'T')
      ORDER BY rank DESC, crawls.url_id DESC, crawl_chunks.crawl_id DESC, crawl_chunks.order_index DESC
      LIMIT ${chunkCap}
    ),
    content AS (
      SELECT DISTINCT ON (url_id) url_id, rank, chunk_markdown
      FROM ranked_chunks
      ORDER BY url_id, rank DESC, crawl_id DESC, order_index DESC
    ),
    `)
    .append(
      params.trusted
        ? sql``
        : sql`content_page AS (
      SELECT url_id, rank, chunk_markdown
      FROM content
      WHERE NOT ${params.skipContent}::boolean
        AND (
          ${params.contentScore}::float4 IS NULL
          OR (rank, url_id) < (${params.contentScore}::float4, ${params.contentId}::uuid)
        )
      ORDER BY rank DESC, url_id DESC
      LIMIT ${fetchLimit}
    ),
    `,
    )
    .append(sql`url_match AS (
      SELECT urls.id AS url_id
      FROM urls`)
    .append(addressFilters(params))
    .append(
      params.trusted || params.urlCursorId === null
        ? sql``
        : sql` AND urls.id < ${params.urlCursorId}::uuid`,
    )
    .append(
      params.trusted
        ? trustedPage(params)
        : sql` ORDER BY urls.id DESC
      LIMIT ${fetchLimit}
    ),
    merged AS (
      SELECT 0::float8 AS trust, url_id, rank, chunk_markdown, (rank IS NULL) AS rank_is_null FROM content_page
      UNION ALL
      SELECT 0::float8, url_id, NULL::float4, NULL::text, true AS rank_is_null FROM url_match
      ORDER BY rank_is_null, rank DESC NULLS LAST, url_id DESC
      LIMIT ${fetchLimit}
    )`,
    ).append(sql`
    SELECT
      view_urls.*, merged.trust AS cursor_trust,
      merged.rank AS cursor_score,
      CASE WHEN merged.chunk_markdown IS NOT NULL
        THEN ts_headline(
          'voucha_english',
          snippet_source.plain_text,
          q.tsq,
          'StartSel=⟦MARK⟧, StopSel=⟦/MARK⟧, MaxFragments=2, MinWords=5, MaxWords=30'
        )
        ELSE NULL
      END AS snippet,
      CASE WHEN merged.rank IS NOT NULL THEN 'content'::text ELSE 'url'::text END AS match_type
    FROM merged
    CROSS JOIN q
    /* Takes the Markdown marks off before the headline is cut, so that link addresses do not use up
       its words. In order: images, links, table and divider rules, table rows, line marks, code, the
       emphasis marks, _italic_, escapes. The emphasis marks share one pass, so that marks inside a span
       are not read as a pair with marks outside it. A second pass takes off the asterisks and ~~ found
       inside another span, and leaves __ alone, so a bold __init__ keeps its underscores. Asterisks and
       ~~ may open after a non-ASCII letter, as CJK text has no spaces; after an ASCII letter or digit
       they stay, as in 2**3. An underscore opens no mark inside a word. */
    CROSS JOIN LATERAL (
      SELECT regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
        regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
          merged.chunk_markdown,
          '!\\[(\\\\.|[^][\\\\])*\\]\\(([^()]|\\([^()]*\\))*\\)', ' ', 'g'),
          '\\[((?:\\\\.|[^][\\\\])*)\\]\\(([^()]|\\([^()]*\\))*\\)', '\\1', 'g'),
          '^[ \\t|:*_-]{3,}$', '', 'gn'),
          '(^|[ \\t])\\|([ \\t]|$)', '\\1\\2', 'gn'),
          '^[ \\t]*((#{1,6}|>|[-*+])[ \\t]+)+', '', 'gn'),
          '\`+([^\`]+)\`+', '\\1', 'g'),
          '(?<![A-Za-z0-9\\\\])(\\*{2,3})(?!\\s)((?:\\\\[^\\n]|[^*\\n\\\\]|\\*(?!\\*))+)\\1|(?<![A-Za-z0-9_\\\\*])\\*(?!\\s)((?:\\\\[^\\n]|[^*\\n\\\\])+)(?<!\\s)\\*(?!\\*)|(?<![\\w\\\\])__(?!\\s)((?:\\\\[^\\n]|[^*\\n\\\\])+)__|(?<![A-Za-z0-9_\\\\])~~(?!\\s)((?:\\\\[^\\n]|[^~\\n\\\\]|~(?!~))+)~~', '\\2\\3\\4\\5', 'g'),
          '(?<![A-Za-z0-9\\\\])(\\*{2,3})(?!\\s)((?:\\\\[^\\n]|[^*\\n\\\\]|\\*(?!\\*))+)\\1|(?<![A-Za-z0-9_\\\\*])\\*(?!\\s)((?:\\\\[^\\n]|[^*\\n\\\\])+)(?<!\\s)\\*(?!\\*)|(?<![A-Za-z0-9_\\\\])~~(?!\\s)((?:\\\\[^\\n]|[^~\\n\\\\]|~(?!~))+)~~', '\\2\\3\\4', 'g'),
          '(?<![\\w\\\\])_(?![\\s_])((?:\\\\[^\\n]|[^_\\n\\\\]|(?<=[[:alnum:]])_(?=[[:alnum:]]))+)(?<!\\s)_(?!\\w)', '\\1', 'g'),
          '\\\\([][!-/:-@\\\\^_\`{|}~])', '\\1', 'g'
      ) AS plain_text
    ) snippet_source
    JOIN view_urls ON view_urls.id = merged.url_id
    /* outer ORDER BY re-applies the same sort after the view_urls JOIN; do not remove — it
       ensures deterministic output even though merged already limits and sorts internally */
    ORDER BY merged.trust DESC, merged.rank_is_null, merged.rank DESC NULLS LAST, merged.url_id DESC`)
}

function addressFilters(params: WebSearchQueryParams) {
  return sql`
      JOIN url_hostnames ON url_hostnames.id = urls.hostname_id
      WHERE NOT url_hostnames.is_blocked
        AND url_hostnames.is_crawlable
        AND NOT EXISTS (SELECT 1 FROM content WHERE content.url_id = urls.id)`
    .append(siteFilterSql(params.reversedSite))
    .append(params.likeQuery === null ? sql`` : sql` AND urls.url ILIKE ${params.likeQuery}`)
}

function trustedPage(params: WebSearchQueryParams) {
  const id = params.contentId ?? params.urlCursorId
  return sql`
   ORDER BY urls.id DESC
   LIMIT ${params.chunkCap}
 ), vouched_match AS (
   SELECT urls.id AS url_id
   FROM relation__user__vouch__url v
   JOIN users voucher ON voucher.id = v.subject_id
   JOIN urls address ON address.id = v.object_id
   JOIN urls ON urls.id = COALESCE(address.canonical_url_id, address.id)
     OR urls.canonical_url_id = COALESCE(address.canonical_url_id, address.id)`.append(
    addressFilters(params),
  ).append(sql`
     AND v.deleted_at IS NULL AND voucher.deleted_at IS NULL
     AND NOT EXISTS (
       SELECT 1 FROM user_suspensions WHERE user_id = voucher.id AND lifted_at IS NULL
     )
   GROUP BY urls.id
   ORDER BY MAX(v.created_at) DESC, urls.id DESC
   LIMIT ${params.chunkCap}
 ), addresses AS (
   SELECT url_id FROM url_match
   UNION SELECT url_id FROM vouched_match
 ), matches AS (
   SELECT url_id, rank, chunk_markdown FROM content
   UNION ALL SELECT url_id,NULL::float4,NULL::text FROM addresses
 ), scored AS MATERIALIZED (
   SELECT m.*, m.rank IS NULL AS rank_is_null,
     host.votes_score_net * ${getSearchSetting('site_weight')}::float8 +
     ${getSearchSetting('vouch_weight')}::float8 * (
       SELECT COUNT(DISTINCT v.subject_id)
       FROM urls a JOIN relation__user__vouch__url v ON v.object_id=a.id
       JOIN users u ON u.id=v.subject_id
       WHERE (a.id=COALESCE(page.canonical_url_id,page.id) OR a.canonical_url_id=COALESCE(page.canonical_url_id,page.id))
         AND v.deleted_at IS NULL AND u.deleted_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM user_suspensions WHERE user_id=u.id AND lifted_at IS NULL)
     ) AS trust
   FROM matches m JOIN urls page ON page.id=m.url_id
   JOIN url_hostnames host ON host.id=page.hostname_id
 ), merged AS (
   SELECT * FROM scored
   WHERE ${id}::uuid IS NULL OR (trust,COALESCE(rank,-1::float4),url_id)
      < (${params.trust}::float8,${params.contentScore ?? -1}::float4,${id}::uuid)
   ORDER BY trust DESC, rank DESC NULLS LAST,url_id DESC
   LIMIT ${params.fetchLimit}
 )`)
}

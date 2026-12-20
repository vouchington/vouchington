import sql from 'sql-template-strings'

/** Both projection and eligibility select the latest successful crawl with display metadata. */
export const displayCrawlSql = sql`
        FROM crawls c
        WHERE c.url_id = cu.canonical_id
          AND c.id >= fn_min_child_uuidv7(cu.canonical_id)
          AND c.completed_at IS NOT NULL AND c.network_error IS NULL
          AND c.response_status_code BETWEEN 200 AND 299
          AND (
            c.embed_metadata IS NOT NULL
            OR EXISTS (
              SELECT 1
              FROM jsonb_each(COALESCE(c.meta_tags, '{}'::jsonb)) AS tag(key, value)
              WHERE LOWER(tag.key) IN (
                'og:image', 'twitter:image', 'og:audio', 'og:title', 'twitter:title',
                'og:description', 'twitter:description', 'og:site_name'
              )
                AND jsonb_typeof(tag.value) = 'string'
                AND NULLIF(TRIM(tag.value #>> '{}'), '') IS NOT NULL
            )
            OR c.embed_oembed_resolved_at IS NOT NULL
          )
        ORDER BY c.id DESC LIMIT 1`

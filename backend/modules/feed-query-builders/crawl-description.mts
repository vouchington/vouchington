import sql from 'sql-template-strings'

/** Description of crawl c, preferring resolved embed metadata over page tags. */
export function crawlDescriptionSql() {
  return sql`COALESCE(
    NULLIF(TRIM(c.embed_metadata->>'description'), ''),
    (SELECT TRIM(tag.value #>> '{}')
     FROM jsonb_each(c.meta_tags) AS tag(key, value)
     WHERE LOWER(tag.key) IN ('og:description', 'twitter:description', 'description')
       AND jsonb_typeof(tag.value) = 'string'
       AND NULLIF(TRIM(tag.value #>> '{}'), '') IS NOT NULL
     ORDER BY CASE LOWER(tag.key) WHEN 'og:description' THEN 1 WHEN 'twitter:description' THEN 2 ELSE 3 END
     LIMIT 1)
  )`
}

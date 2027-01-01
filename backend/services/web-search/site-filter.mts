import sql, { type SQLStatement } from 'sql-template-strings'

/**
 * Limits `url_hostnames` to one site and its subdomains, or adds nothing when no site is set. The
 * subdomains are a range (`/` follows `.` in byte order), so an index serves them when the value is
 * a bound parameter; `LIKE` would not.
 */
export function siteFilterSql(reversedSite: string | null): SQLStatement {
  if (reversedSite === null) return sql``
  return sql` AND (
    url_hostnames.reversed_hostname COLLATE "C" = ${reversedSite}
    OR (
      url_hostnames.reversed_hostname COLLATE "C" >= ${`${reversedSite}.`}
      AND url_hostnames.reversed_hostname COLLATE "C" < ${`${reversedSite}/`}
    )
  )`
}

/** Both address pools omit pages already selected by the full-text search. */
export function addressFilters(params: { reversedSite: string | null; likeQuery: string | null }) {
  return sql`
      JOIN url_hostnames ON url_hostnames.id = urls.hostname_id
      WHERE NOT url_hostnames.is_blocked
        AND url_hostnames.is_crawlable
        AND NOT EXISTS (SELECT 1 FROM content WHERE content.url_id = urls.id)`
    .append(siteFilterSql(params.reversedSite))
    .append(params.likeQuery === null ? sql`` : sql` AND urls.url ILIKE ${params.likeQuery}`)
}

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

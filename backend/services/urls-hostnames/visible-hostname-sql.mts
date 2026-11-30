/**
 * SQL condition on a `url_hostnames` row aliased `uh`: publicly introduced, and neither the
 * hostname nor any parent domain is blocked, as `getLocalHostnamePolicies` counts it. Used by name
 * and URL-text lookups so they cannot probe hostnames a viewer may not see.
 */
export const VISIBLE_HOSTNAME_SQL = `uh.publicly_introduced_at IS NOT NULL
      AND NOT EXISTS (
        SELECT 1
        FROM url_hostnames blocked
        WHERE blocked.is_blocked
          AND blocked.hostname = ANY(ARRAY(
            SELECT array_to_string(
              (string_to_array(uh.hostname, '.'))[suffix.i:cardinality(string_to_array(uh.hostname, '.'))],
              '.'
            )
            FROM generate_series(1, cardinality(string_to_array(uh.hostname, '.'))) AS suffix(i)
          ))
      )`

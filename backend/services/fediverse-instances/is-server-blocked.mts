import { read } from '@data-stores/psql'
import { normalizeHostname } from '@ts-shared/utils/urls'
import sql from 'sql-template-strings'

/**
 * Whether this server, or a domain it sits under, is blocked: a blocked server could otherwise come
 * back from a new subdomain. A site-wide hostname block counts too, so staff never block a domain
 * twice. A server outside the directory is allowed unless such a block covers it. A hostname that
 * cannot be read counts as blocked.
 */
export async function isFediverseServerBlocked(hostname: string): Promise<boolean> {
  const normalized = normalizeHostname(hostname)
  if (!normalized) return true
  const labels = normalized.split('.')
  const domains = labels.map((_, index) => labels.slice(index).join('.'))
  const { rows } = await read<{ is_blocked: boolean }>(sql`/* isFediverseServerBlocked */
    SELECT EXISTS (
      SELECT 1
      FROM url_hostnames h
      WHERE h.hostname = ANY(${domains}::text[])
        AND (h.is_blocked OR EXISTS (
          SELECT 1
          FROM topics t
          JOIN fediverse_instance_topics fi ON fi.topic_id = t.id
          WHERE t.hostname_id = h.id
            AND t.topic_type = 'fediverse_instance'
            AND t.deleted_at IS NULL
            AND t.merged_into_topic_id IS NULL
            AND fi.integration_status = 'blocked'
        ))
    ) AS is_blocked
  `)
  return rows[0]!.is_blocked
}

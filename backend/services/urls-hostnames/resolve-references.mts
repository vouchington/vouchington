import { read } from '@data-stores/psql'
import { VISIBLE_HOSTNAME_SQL } from './visible-hostname-sql.mts'
import net from 'node:net'
import { isUUID } from '@modules/utils'
import { isPublicHostname } from '@modules/utils/urls'

export type UrlHostnameReference = { id: string }

const HOSTNAME_LABEL = /^(?!-)[a-z0-9-]+(?<!-)$/

/**
 * The stored form of a hostname typed by a person: lower case, IDNs as punycode. Null when the
 * value is not a bare hostname with well-formed labels.
 */
export function parseHostnameReference(value: string): string | null {
  const trimmed = value.trim()
  const ipv6 = /^\[([0-9a-f:.]+)\]$/i.exec(trimmed)
  if (ipv6) {
    const hostname = net.isIPv6(ipv6[1]!) ? new URL(`https://${trimmed}`).hostname : null
    return hostname && isPublicHostname(hostname) ? hostname : null
  }
  if (!trimmed || /[\s/?#@:\\]/.test(trimmed)) return null
  try {
    // The URL table stores hostnames without trailing dots.
    const hostname = new URL(`https://${trimmed}`).hostname.replace(/\.+$/, '')
    return hostname.split('.').every(label => HOSTNAME_LABEL.test(label)) ? hostname : null
  } catch {
    return null
  }
}

/**
 * URL hostname id or hostname, in one statement. A value that is neither names nothing. A name
 * only matches publicly introduced, unblocked hostnames, so a name cannot probe email-only or
 * blocked domains.
 */
export async function getUrlHostnamesByReferenceBatch(
  references: readonly string[],
): Promise<Array<UrlHostnameReference | null>> {
  const ids: string[] = []
  const idOrders: number[] = []
  const hostnames: string[] = []
  const hostnameOrders: number[] = []
  for (const [order, reference] of references.entries()) {
    const trimmed = reference.trim()
    if (isUUID(trimmed)) {
      ids.push(trimmed)
      idOrders.push(order)
    } else {
      const hostname = parseHostnameReference(trimmed)
      if (!hostname) continue
      hostnames.push(hostname)
      hostnameOrders.push(order)
    }
  }
  if (ids.length + hostnames.length === 0) return references.map(() => null)
  const { rows } = await read<{ id: string; input_order: number }>(
    `/* getUrlHostnamesByReferenceBatch */
    WITH id_input AS (
      SELECT unnest($1::uuid[]) AS id, unnest($2::int[]) AS input_order
    ),
    hostname_input AS (
      SELECT unnest($3::text[]) AS hostname, unnest($4::int[]) AS input_order
    ),
    hits AS (
      SELECT uh.id, id_input.input_order
      FROM url_hostnames uh
      JOIN id_input ON uh.id = id_input.id
      UNION ALL
      SELECT uh.id, hostname_input.input_order
      FROM url_hostnames uh
      JOIN hostname_input ON uh.hostname = hostname_input.hostname
      WHERE ${VISIBLE_HOSTNAME_SQL}
    )
    SELECT id, input_order FROM hits`,
    [ids, idOrders, hostnames, hostnameOrders],
  )
  const byOrder = new Map(rows.map(row => [row.input_order, { id: row.id }]))
  return references.map((_reference, order) => byOrder.get(order) ?? null)
}

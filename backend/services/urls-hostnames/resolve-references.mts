import { read } from '@data-stores/psql'
import { isUUID } from '@modules/utils'
import { isHostname } from '@ts-shared/utils/urls'

export type UrlHostnameReference = { id: string }

/** URL hostname id or hostname, in one statement. A value that is neither names nothing. */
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
    } else if (isHostname(trimmed.toLowerCase())) {
      hostnames.push(trimmed.toLowerCase())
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
    )
    SELECT DISTINCT ON (input_order) id, input_order
    FROM hits
    ORDER BY input_order, id`,
    [ids, idOrders, hostnames, hostnameOrders],
  )
  const byOrder = new Map(rows.map(row => [row.input_order, { id: row.id }]))
  return references.map((_reference, order) => byOrder.get(order) ?? null)
}

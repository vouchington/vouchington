import { read } from '@data-stores/psql'
import { VISIBLE_HOSTNAME_SQL } from '@services/urls-hostnames/visible-hostname-sql'
import { isUUID, normalizeUrlForUrlTable } from '@modules/utils'

export type UrlReference = { id: string }

/**
 * URL id or URL, in one statement. A URL is normalized as the URL table stores it. A value that is
 * neither a UUID nor a URL names nothing. A URL only matches by text when its hostname is publicly
 * introduced and unblocked, as for a hostname name, so text cannot probe hidden hostnames.
 */
export async function getUrlsByReferenceBatch(
  references: readonly string[],
): Promise<Array<UrlReference | null>> {
  const ids: string[] = []
  const idOrders: number[] = []
  const urls: string[] = []
  const urlOrders: number[] = []
  const urlPriorities: number[] = []
  for (const [order, reference] of references.entries()) {
    const trimmed = reference.trim()
    if (isUUID(trimmed)) {
      ids.push(trimmed)
      idOrders.push(order)
      continue
    }
    try {
      // The table keeps a few HTTP-only rows, so an http reference tries the stored form first
      // and the HTTPS form second.
      const stored = normalizeUrlForUrlTable(trimmed, { preserveHttp: true }).toString()
      const forms = [stored]
      try {
        forms.push(normalizeUrlForUrlTable(trimmed).toString())
      } catch {
        // The HTTPS form can exceed the length limit when the stored form is at it.
      }
      for (const [priority, url] of [...new Set(forms)].entries()) {
        urls.push(url)
        urlOrders.push(order)
        urlPriorities.push(priority)
      }
    } catch {
      // Not a URL, so it names nothing.
    }
  }
  if (ids.length + urls.length === 0) return references.map(() => null)
  const { rows } = await read<{ id: string; input_order: number }>(
    `/* getUrlsByReferenceBatch */
    WITH id_input AS (
      SELECT unnest($1::uuid[]) AS id, unnest($2::int[]) AS input_order
    ),
    url_input AS (
      SELECT unnest($3::text[]) AS url, unnest($4::int[]) AS input_order,
        unnest($5::int[]) AS priority
    ),
    hits AS (
      SELECT u.id, id_input.input_order, 0 AS priority
      FROM urls u
      JOIN id_input ON u.id = id_input.id
      UNION ALL
      SELECT u.id, url_input.input_order, url_input.priority
      FROM urls u
      JOIN url_input ON u.url = url_input.url
      JOIN url_hostnames uh ON uh.id = u.hostname_id
      WHERE ${VISIBLE_HOSTNAME_SQL}
    )
    SELECT DISTINCT ON (input_order) id, input_order
    FROM hits
    ORDER BY input_order, priority, id`,
    [ids, idOrders, urls, urlOrders, urlPriorities],
  )
  const byOrder = new Map(rows.map(row => [row.input_order, { id: row.id }]))
  return references.map((_reference, order) => byOrder.get(order) ?? null)
}

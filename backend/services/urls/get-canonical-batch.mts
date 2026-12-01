import { read } from '@data-stores/psql'
import { isUUID, normalizeUrlForUrlTable } from '@modules/utils'

export type CanonicalUrl = { id: string; hostname: string }

/**
 * URL id or URL text in one statement, with the id and hostname of the stored URL. Text is
 * normalized as the URL table stores it, and an HTTP reference tries the stored HTTP form first
 * and the HTTPS form second. A value that names no stored URL is null. Whether the hostname may
 * be named is the caller's check against the hostname cache.
 */
export async function getCanonicalUrlsByAnyBatch(
  references: readonly string[],
): Promise<Array<CanonicalUrl | null>> {
  const ids: string[] = []
  const idOrders: number[] = []
  const urls: string[] = []
  const urlOrders: number[] = []
  const urlPriorities: number[] = []
  for (const [order, reference] of references.entries()) {
    const trimmed = reference.trim()
    if (isUUID(trimmed)) {
      ids.push(trimmed.toLowerCase())
      idOrders.push(order)
      continue
    }
    try {
      // The table keeps a few HTTP-only rows, so an http reference tries the stored form first
      // and the HTTPS form second.
      const forms = [normalizeUrlForUrlTable(trimmed, { preserveHttp: true }).toString()]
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
  const { rows } = await read<{ id: string; hostname: string; input_order: number }>(
    `/* getCanonicalUrlsByAnyBatch */
    WITH id_input AS (
      SELECT unnest($1::uuid[]) AS id, unnest($2::int[]) AS input_order
    ),
    url_input AS (
      SELECT unnest($3::text[]) AS url, unnest($4::int[]) AS input_order,
        unnest($5::int[]) AS priority
    ),
    hits AS (
      SELECT u.id, h.hostname, id_input.input_order, 0 AS priority
      FROM urls u
      JOIN url_hostnames h ON h.id = u.hostname_id
      JOIN id_input ON u.id = id_input.id
      UNION ALL
      SELECT u.id, h.hostname, url_input.input_order, url_input.priority
      FROM urls u
      JOIN url_hostnames h ON h.id = u.hostname_id
      JOIN url_input ON u.url = url_input.url
    )
    SELECT DISTINCT ON (input_order) id, hostname, input_order
    FROM hits
    ORDER BY input_order, priority, id`,
    [ids, idOrders, urls, urlOrders, urlPriorities],
  )
  const byOrder = new Map(
    rows.map(row => [row.input_order, { id: row.id, hostname: row.hostname }]),
  )
  return references.map((_reference, order) => byOrder.get(order) ?? null)
}

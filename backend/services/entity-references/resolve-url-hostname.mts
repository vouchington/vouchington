import { isHostname } from '@ts-shared/utils/urls'
import { getUrlHostnameByAnyCachedBatch } from '@services/entity-fetch'
import { parseHostnameReference } from '@services/urls-hostnames/parse-hostname-reference'
import type { ViewHostname } from '@services/urls-hostnames/types'

export type UrlHostnameReference = { id: string }

/** The hostname and each parent domain, as the blocked-domain policy counts them. */
function hostnameWithParents(hostname: string): string[] {
  const labels = hostname.split('.')
  return labels.map((_label, index) => labels.slice(index).join('.'))
}

/**
 * The hostnames a name may reach: publicly introduced, and neither the hostname nor a parent domain
 * blocked. A hidden or blocked hostname is left out, so a name resolves like a missing one and
 * cannot probe it. One cached batch reads the hostnames and their parents.
 */
export async function getVisibleHostnamesByName(
  hostnames: readonly string[],
): Promise<Map<string, ViewHostname>> {
  const names = [...new Set(hostnames.filter(hostname => isHostname(hostname)))]
  if (names.length === 0) return new Map()
  const keys = [...new Set(names.flatMap(hostnameWithParents))]
  const rows = await getUrlHostnameByAnyCachedBatch(keys)
  const rowsByName = new Map(
    keys.flatMap((key, index) => (rows[index] ? [[key, rows[index]!] as const] : [])),
  )
  return new Map(
    names.flatMap(name => {
      const row = rowsByName.get(name)
      const blocked = hostnameWithParents(name).some(domain => rowsByName.get(domain)?.is_blocked)
      return row?.publicly_introduced_at && !blocked ? [[name, row] as const] : []
    }),
  )
}

/** Hostname names, in order, through the hostname cache. A value that is no hostname names nothing. */
export async function resolveUrlHostnames(
  references: readonly string[],
): Promise<Array<UrlHostnameReference | null>> {
  const hostnames = references.map(reference => parseHostnameReference(reference))
  const visible = await getVisibleHostnamesByName(hostnames.flatMap(name => (name ? [name] : [])))
  return hostnames.map(name => {
    const row = name ? visible.get(name) : undefined
    return row ? { id: row.id } : null
  })
}

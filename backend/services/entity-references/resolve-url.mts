import { getCanonicalUrlByAnyCachedBatch } from '@services/entity-fetch'
import { getVisibleHostnamesByName } from './resolve-url-hostname.mts'

export type UrlReference = { id: string }

/**
 * URL ids or URLs, in order, through the URL cache. A URL only resolves when its hostname is one a
 * hostname name may reach, so text cannot probe hidden or blocked hostnames.
 */
export async function resolveUrls(
  references: readonly string[],
): Promise<Array<UrlReference | null>> {
  const urls = await getCanonicalUrlByAnyCachedBatch(references.map(reference => reference.trim()))
  const visible = await getVisibleHostnamesByName(urls.flatMap(url => (url ? [url.hostname] : [])))
  return urls.map(url => (url && visible.has(url.hostname) ? { id: url.id } : null))
}

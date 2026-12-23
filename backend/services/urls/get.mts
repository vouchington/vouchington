import { isUUID, normalizeUrlForUrlTable } from '@modules/utils'
import { read, withPrimaryReads, write } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import type { ViewUrl } from './types.mts'
import createHttpError from 'http-errors'
import { caches } from '@services/entity-cache/caches'
import { getUrlHostnameByAnyCached } from '@services/urls-hostnames/get-cached'
import type { ViewHostname } from '@services/urls-hostnames/types'
import { getCanonicalUrlsByAnyBatch } from './get-canonical-batch.mts'

export const getUrlById = async (
  id: string,
  options: QueryOptions = {},
): Promise<ViewUrl | null> => {
  const query = options.readOnly === false ? write : read
  const { rows } = await query<ViewUrl>(
    `/* getUrlById */
    SELECT * FROM view_urls
    WHERE id = $1
    LIMIT 1
  `,
    [id],
    options,
  )
  return rows[0] || null
}

// Normalize the URL to match URL-table storage: http upgrades, fragments strip,
// and URL parser canonicalization such as host lowercasing/trailing origin slash.
function toStoredUrlText(reference: string): string {
  try {
    return normalizeUrlForUrlTable(reference).toString()
  } catch (err) {
    throw createHttpError(422, 'Invalid URL identifier: must be a UUID or a valid URL', {
      cause: err,
    })
  }
}

export const getUrlByAny = async (
  id: string,
  options: QueryOptions = {},
): Promise<ViewUrl | null> => {
  let filter: string
  let param: string
  if (isUUID(id)) {
    filter = 'id = $1'
    param = id
  } else {
    param = toStoredUrlText(id)
    filter = 'url = $1'
  }
  const query = options.readOnly === false ? write : read
  const { rows } = await query<ViewUrl>(
    `/* getUrlByAny */
    WITH url_id AS (
      SELECT id
      FROM urls
      WHERE ${filter}
      LIMIT 1
    )
    SELECT view_urls.* FROM view_urls
    JOIN url_id ON url_id.id = view_urls.id
    LIMIT 1
  `,
    [param],
    options,
  )
  return rows[0] || null
}

// Misses fill from the primary: a lagging replica would re-cache the row a write just evicted.
const getCachedUrl = caches.urls.cacheGetByAny((id: string) => getUrlByAny(id, { readOnly: false }))
const getCachedUrlIds = caches.canonical_urls.cacheGetByAnyBatch((urls: string[]) =>
  withPrimaryReads(() => getCanonicalUrlsByAnyBatch(urls)),
)

/** The URL snapshot names its hostname; every hostname field comes from the hostname cache. */
export function withCachedHostname(url: ViewUrl, host: ViewHostname): ViewUrl {
  const { publicly_introduced_at: _introducedAt, ...hostname } = host
  return { ...url, hostname: { ...url.hostname, ...hostname } }
}

/**
 * Keep URL identity cached while reading mutable hostname policy from its own cache. The URL cache
 * is keyed by id only, because a write cannot evict every spelling of a URL or of its id.
 */
export async function getUrlByAnyCached(reference: string): Promise<ViewUrl | null> {
  const id = isUUID(reference) ? reference.toLowerCase() : await getStoredUrlId(reference)
  if (!id) return null
  const url = await getCachedUrl(id)
  if (!url) return null
  const hostname = await getUrlHostnameByAnyCached(url.hostname.id)
  return hostname ? withCachedHostname(url, hostname) : null
}

/** A stored URL never changes its id or text, so this resolution needs no eviction. */
async function getStoredUrlId(reference: string): Promise<string | null> {
  const [stored] = await getCachedUrlIds([toStoredUrlText(reference)])
  return stored?.id ?? null
}

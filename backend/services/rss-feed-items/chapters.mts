import { cacheDefinitions } from '@data-stores/valkey/cache-definitions'
import onError from '@modules/on-error'
import { HttpResponseSizeError, readResponseBodyAsBuffer } from '@modules/utils/http-body'
import { isPublicHostname, normalizeUrlForUrlTable } from '@modules/utils/urls'
import { safeFetch, UnsafeUrlError } from 'ssrf-guard/node'
import { recordValue, stringValue } from './chapters-values.mts'
import { normalizePodcastChapters, type PodcastChapter } from './chapters-normalize.mts'
import { getRssFeedItemByIdCachedBatch } from './get-cached.mts'
import { ValkeyCache } from '@data-stores/valkey/cache'
import { stableSerialize } from '@services/entity-cache/search-cache'
import { getAnonymousCacheGeneration } from '@services/entity-cache/anonymous-cache-generation'
import { SEARCH_CACHE_TTL_SECONDS } from '@services/entity-cache/search-cache-ttl'

const CHAPTERS_FETCH_TIMEOUT_MS = 5000
const CHAPTERS_MAX_REDIRECT_HOPS = 5
const CHAPTERS_MAX_SIZE_BYTES = 256 * 1024
const CHAPTERS_CONTENT_TYPES = 'application/json, application/*+json;q=0.9, */*;q=0.1'

export { type PodcastChapter } from './chapters-normalize.mts'

type ChapterSource = { itemId: string; chaptersUrl: string; generation: string }
class ChapterDownloadFailed extends Error {}

// The source URL is case-sensitive. The item is checked before every lookup and legal
// removals retire in-flight fills along with the other public content caches.
const chapterCache = new ValkeyCache<ChapterSource>({
  ...cacheDefinitions.podcast_chapters,
  ttlSeconds: SEARCH_CACHE_TTL_SECONDS,
  // A persistent failure suppresses downloads briefly. HTTP still gets private, no-store.
  nullTtlSeconds: 15,
  staleRefresh: false,
  keySerializer: stableSerialize,
})
const readChapters = chapterCache.cacheGetByAny(downloadChapters)

/**
 * null means no successful answer was read, including when the cache generation is unavailable.
 * An empty array is a successful, cacheable answer.
 */
export async function getPodcastEpisodeChaptersById(
  rssFeedItemId: string,
): Promise<PodcastChapter[] | null> {
  const [item] = await getRssFeedItemByIdCachedBatch([rssFeedItemId])
  if (!item) return []

  const chaptersUrl = normalizedHttpsUrl(item.data.chapters_url)
  if (!chaptersUrl) return []
  if (!isSupportedChaptersType(item.data.chapters_type)) return []

  try {
    return await readChapters({
      itemId: item.id,
      chaptersUrl,
      generation: await getAnonymousCacheGeneration(),
    })
  } catch (err) {
    if (!(err instanceof ChapterDownloadFailed))
      onError(err instanceof Error ? err : new Error(String(err)))
    return null
  }
}

function parseChapters(body: Buffer): PodcastChapter[] | null {
  let payload: unknown
  try {
    payload = JSON.parse(body.toString('utf8'))
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err
    onError(err)
    return null
  }
  if (!Array.isArray(payload) && !Array.isArray(recordValue(payload)?.chapters))
    throw new ChapterDownloadFailed()
  return normalizePodcastChapters(payload)
}

async function downloadChapters({ chaptersUrl }: ChapterSource): Promise<PodcastChapter[] | null> {
  const abortController = new AbortController()
  const timeoutId = setTimeout(() => {
    abortController.abort(new Error(`Chapter fetch timed out for ${chaptersUrl}`))
  }, CHAPTERS_FETCH_TIMEOUT_MS)
  try {
    const response = await safeFetch(chaptersUrl, {
      headers: { Accept: CHAPTERS_CONTENT_TYPES },
      allowedProtocols: ['https:'],
      maxRedirects: CHAPTERS_MAX_REDIRECT_HOPS,
      signal: abortController.signal,
    })
    if (!response.ok) {
      await response.body?.cancel().catch(onError)
      if (response.status === 404 || response.status === 410) return null
      throw new ChapterDownloadFailed()
    }
    const body = await readResponseBodyAsBuffer({
      response,
      url: response.url,
      maxSizeBytes: CHAPTERS_MAX_SIZE_BYTES,
      signal: abortController.signal,
    })
    return parseChapters(body)
  } catch (err) {
    if (err instanceof UnsafeUrlError || err instanceof HttpResponseSizeError) return null
    throw err
  } finally {
    clearTimeout(timeoutId)
  }
}

function normalizedHttpsUrl(value: unknown): string | null {
  const url = normalizedHttpUrl(value)
  if (!url) return null
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' && isPublicHostname(parsed.hostname) ? url : null
  } catch {
    return null
  }
}

function normalizedHttpUrl(value: unknown): string | null {
  const raw = stringValue(value)
  if (!raw) return null
  try {
    return normalizeUrlForUrlTable(raw, { preserveHttp: true }).toString()
  } catch {
    return null
  }
}

function isSupportedChaptersType(value: unknown): boolean {
  if (value === undefined || value === null) return true
  if (typeof value !== 'string') return false
  const normalized = value.trim().toLowerCase()
  if (!normalized) return true
  return normalized.includes('json')
}

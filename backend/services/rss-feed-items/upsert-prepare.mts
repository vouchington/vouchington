import { rssPlayback } from './rss-playback.mts'
import { getRssFeedItemsWorkLimit } from './work-limits.mts'
import { createRssFeedItemEmbeddingContent } from './content.mts'
import { convertRssFeedItemBody, rssFeedItemSourceHash } from './content-markdown.mts'
import { sanitizeRssFeedItemDates } from './dates.mts'
import type { CrawledRssFeedItem, RssFeedItemToUpsert } from './types.mts'
import { isPublicHostname, normalizeUrlForUrlTable } from '@modules/utils/urls'
import { addUrls, getUrlsByIdBatch } from '@services/urls'
import onError from '@modules/on-error'
import createHttpError from 'http-errors'
import { chunkArray, normalizeRssFeedItemCategories } from './processing-limits.mts'

export type PreparedRssFeedItem = {
  feedItem: CrawledRssFeedItem
  source_sha256: Buffer
  url_id: string
  playback: ReturnType<typeof rssPlayback>
}

/** An item that is ready to be written: its body is Markdown. */
export type RssFeedItemWithHash = PreparedRssFeedItem & {
  feedItem: RssFeedItemToUpsert
  content_sha256: Buffer
}

export function convertPreparedRssFeedItems(
  items: PreparedRssFeedItem[],
): Promise<RssFeedItemWithHash[]> {
  return Promise.all(
    items.map(async item => {
      const feedItem = await convertRssFeedItemBody(item.feedItem)
      const { content_sha256 } = createRssFeedItemEmbeddingContent(feedItem)
      return { ...item, feedItem, content_sha256 }
    }),
  )
}

export const prepareRssFeedItemsForUpsert = async (feedItems: CrawledRssFeedItem[]) => {
  const RSS_FEED_ITEM_SQL_BATCH_SIZE = getRssFeedItemsWorkLimit('sql_batch_size')
  const sanitizedFeedItems: CrawledRssFeedItem[] = feedItems.map(feedItem => {
    const sanitized = sanitizeRssFeedItemDates(feedItem)
    const categories = normalizeRssFeedItemCategories(sanitized.categories)
    return {
      ...sanitized,
      categories: sanitized.categories === undefined ? undefined : categories,
    }
  })

  // Normalize links using the same helper addUrls uses internally. Items whose
  // link fails normalization (invalid URL, non-https) are skipped gracefully.
  const normalizedLinks: (string | null)[] = sanitizedFeedItems.map(feedItem => {
    try {
      const url = normalizeUrlForUrlTable(feedItem.link)
      // Mirrors the isPublicHostname guard inside addUrls — pre-filtering
      // here prevents a spurious 500 log when addUrls silently drops the same hosts.
      return isPublicHostname(url.hostname) ? url.toString() : null
    } catch (err) {
      onError(err instanceof Error ? err : new Error(String(err)))
      return null
    }
  })

  const validLinks = normalizedLinks.filter((link): link is string => link !== null)
  const uniqueLinks = [...new Set(validLinks)]
  const urlChunks = chunkArray(uniqueLinks, RSS_FEED_ITEM_SQL_BATCH_SIZE)
  const urls: Awaited<ReturnType<typeof addUrls>> = []
  for (const chunk of urlChunks) {
    // eslint-disable-next-line no-await-in-loop -- Sequential URL chunks limit write pressure.
    urls.push(...(await addUrls(null, chunk)))
  }
  // A variant's item attaches to its canonical page row, the id link posts store as url_id.
  const urlMap = new Map(urls.map(u => [u.url, u.canonical_url_id ?? u.id]))

  // A URL variant can point at a different player. Use the same source as the embed sidecar.
  const sources = new Map(urls.map(url => [url.id, url.url]))
  const missing = new Set<string>()
  for (const [index, item] of sanitizedFeedItems.entries()) {
    if (item.media_type !== 'video') continue
    const id = urlMap.get(normalizedLinks[index] ?? '')
    if (id && !sources.has(id)) missing.add(id)
  }
  if (missing.size) {
    const canonical = await getUrlsByIdBatch([...missing], { readOnly: false })
    for (const url of canonical) if (url) sources.set(url.id, url.url)
  }

  const preparedOrNull = sanitizedFeedItems.map((feedItem, index): PreparedRssFeedItem | null => {
    const normalizedLink = normalizedLinks[index]
    if (normalizedLink === null) return null
    const url_id = urlMap.get(normalizedLink)
    if (!url_id) {
      onError(
        createHttpError(
          500,
          `url_id missing after addUrls for link: ${feedItem.link} (normalized: ${normalizedLink})`,
        ),
      )
      return null
    }
    return {
      feedItem,
      source_sha256: rssFeedItemSourceHash(feedItem),
      url_id,
      playback: rssPlayback(feedItem, sources.get(url_id)),
    }
  })

  return preparedOrNull.filter(item => item !== null)
}

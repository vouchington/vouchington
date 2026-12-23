import {
  matchEmbedProvider,
  peerTubeProvider,
  vimeoProvider,
  youtubeProvider,
} from '@vouchington/embeds/providers'
import type { CrawledRssFeedItem } from '@services/rss-feed-items/types'
import type { ParsedFeed } from './types.mts'
import {
  classifyItemMediaType,
  extractEnclosure,
  extractVideoId,
  extractDuration,
  extractThumbnail,
  extractFirstImageSrc,
} from '@services/rss-feed-items/media-classify'
import { sanitizeRssFeedItemDateString, itemIsoDate } from '@services/rss-feed-items/dates'
import {
  analyzeRssFeedItemCategories,
  getRssFeedItemIngestionLimit,
} from '@services/rss-feed-items/processing-limits'
import { readContentFields, type RssFeedItemContentFields } from './content-fields.mts'
import {
  itemCategories,
  itemGuid,
  itemLink,
  feedTextValue,
} from '@services/rss-feed-items/clean-helpers'
import {
  extractMediaStarRating,
  extractMediaStatistics,
} from '@services/rss-feed-items/media-community'
import { extractPodcastChaptersReference } from '@services/rss-feed-items/chapters-reference'

const VIDEO_PROVIDERS = [youtubeProvider, vimeoProvider, peerTubeProvider] as const

export type RssFeedItemBuildStats = {
  totalParsedItems: number
  validItemsBeforeCap: number
  returnedItems: number
  itemCap: number
  itemTruncatedCount: number
  categoryCap: number
  // Category truncation counts apply to returned items; itemTruncatedCount covers dropped items.
  categoryTruncatedItemCount: number
  categoryTruncatedCount: number
}

export type BoundedRssFeedItems = {
  items: CrawledRssFeedItem[]
  stats: RssFeedItemBuildStats
}

export function buildBoundedRssFeedItemsFromFeed(
  feed: ParsedFeed,
  feedUrl?: string,
  options: { maxItems?: number } = {},
): BoundedRssFeedItems {
  const items = (feed.items ?? feed.entries ?? []) as unknown[]
  const resolvedFeedUrl = feedUrl?.trim() ?? ''
  const maxItems = options.maxItems ?? getRssFeedItemIngestionLimit('fetch_max_items')
  const categoryCap = getRssFeedItemIngestionLimit('item_max_categories')
  const contentLimits = {
    maxBytes: getRssFeedItemIngestionLimit('item_content_max_bytes'),
    maxDescriptionCharacters: getRssFeedItemIngestionLimit('item_description_max_characters'),
  }
  const itemCap = Number.isFinite(maxItems) ? maxItems : items.length
  const result: CrawledRssFeedItem[] = []
  let validItemsBeforeCap = 0
  let categoryTruncatedItemCount = 0
  let categoryTruncatedCount = 0

  for (const rawItem of items) {
    const item = rawItem as Record<string, unknown>
    const rawLink = itemLink(item)?.trim()
    if (!rawLink) continue
    let link: string
    try {
      link = resolvedFeedUrl
        ? new URL(rawLink, resolvedFeedUrl).toString()
        : new URL(rawLink).toString()
    } catch {
      continue
    }
    const guid = itemGuid(item) ?? link
    validItemsBeforeCap += 1
    if (result.length >= itemCap) continue

    const categoryAnalysis = analyzeRssFeedItemCategories(itemCategories(item), categoryCap)
    const builtItem = buildFeedItem(
      item,
      readContentFields(item, contentLimits),
      link,
      guid,
      categoryAnalysis.categories,
      resolvedFeedUrl,
    )
    if (categoryAnalysis.truncatedCount > 0) {
      categoryTruncatedItemCount += 1
      categoryTruncatedCount += categoryAnalysis.truncatedCount
    }
    result.push(builtItem)
  }

  return {
    items: result,
    stats: {
      totalParsedItems: items.length,
      validItemsBeforeCap,
      returnedItems: result.length,
      itemCap,
      itemTruncatedCount: Math.max(0, validItemsBeforeCap - result.length),
      categoryCap,
      categoryTruncatedItemCount,
      categoryTruncatedCount,
    },
  }
}

function buildFeedItem(
  item: Record<string, unknown>,
  contentFields: RssFeedItemContentFields,
  link: string,
  guid: string,
  categories: string[],
  feedUrl?: string,
): CrawledRssFeedItem {
  const mediaStarRating = extractMediaStarRating(item)
  const mediaStatistics = extractMediaStatistics(item)

  const mediaType = classifyItemMediaType(item)
  const enclosure = extractEnclosure(item)
  const ytVideoId = extractVideoId(item)
  const thumbnailUrl = extractThumbnail(item) ?? extractFirstImageSrc(contentFields.body_html ?? '')
  const chaptersReference = extractPodcastChaptersReference(item, feedUrl)
  const durationSeconds = extractDuration(item)
  let videoId: string | undefined
  let videoPlatform: string | undefined
  let playerUrl: string | undefined
  if (mediaType === 'video') {
    const matchedProvider = matchEmbedProvider(
      ytVideoId ? `https://www.youtube.com/watch?v=${encodeURIComponent(ytVideoId)}` : link,
      VIDEO_PROVIDERS,
    )
    if (matchedProvider) {
      videoId = matchedProvider.match.resourceId
      videoPlatform = matchedProvider.provider.key
      if (
        matchedProvider.match.playerUrl &&
        (videoPlatform === 'youtube' || videoPlatform === 'vimeo')
      ) {
        playerUrl = matchedProvider.match.playerUrl.toString()
      }
    }
  }

  return {
    link,
    guid,
    pubDate: sanitizeRssFeedItemDateString(item.pubDate),
    isoDate: itemIsoDate(item),
    title: feedTextValue(item.title),
    ...contentFields,
    ...(mediaStarRating && { 'media:starRating': mediaStarRating }),
    ...(mediaStatistics && { 'media:statistics': mediaStatistics }),
    // Crawler parsing is complete metadata: an empty list explicitly retracts prior categories.
    categories,
    media_type: mediaType,
    ...(enclosure?.url && { enclosure_url: enclosure.url }),
    ...(enclosure?.type && { enclosure_type: enclosure.type }),
    ...(enclosure?.length !== undefined && { enclosure_length: enclosure.length }),
    ...(durationSeconds !== null && { duration_seconds: durationSeconds }),
    ...(thumbnailUrl && { thumbnail_url: thumbnailUrl }),
    ...(chaptersReference && {
      chapters_url: chaptersReference.url,
      ...(chaptersReference.type && { chapters_type: chaptersReference.type }),
    }),
    ...(videoId && { video_id: videoId }),
    ...(videoPlatform && { video_platform: videoPlatform }),
    ...(playerUrl && { player_url: playerUrl }),
  }
}

import { isAdminUser } from '@services/users'
import { getBookmarksWorkLimit } from '@services/bookmarks/work-limits'
import type { PrivateUser } from '@services/users/types'
import { areHackerNewsReferencesVisible } from '@services/urls/hacker-news-visibility-config'
import { fillFromPrimary } from '@services/entity-cache/fill-from-primary'
import { createSearchCache } from '@services/entity-cache/search-cache'
import { getRssFeedItemFeedIds } from '@services/feeds/rss-feed-items/get-ids'
import type { RssFeedItemFeedOptions } from '@services/feeds/types'
import { getRssFeedItemEmbedsByItems } from '@services/rss-feed-items/get-rss-feed-item-embeds'
import { getStoriesByIdBatch } from './get.mts'
import { getStoryPreviews } from './story-previews.mts'
import { getStoryRelatedItemsConfig } from './story-related-items-config.mts'
import { getRssFeedItemHackerNewsSummaries } from '@services/urls/hacker-news-sidecars'

export const getCommunityNewsIdsCached = createSearchCache(
  'community_news_ids_anon',
  (options: RssFeedItemFeedOptions) => getRssFeedItemFeedIds(null, options),
)

export const getStoriesCached = createSearchCache(
  'news_stories_anon',
  fillFromPrimary(({ storyIds }: { storyIds: string[] }) => getStoriesByIdBatch(storyIds)),
)

type PreviewResults = Parameters<typeof getStoryPreviews>[1]
const previewCache = createSearchCache(
  'news_previews_anon',
  ({ results, limit }: { results: PreviewResults; limit: number }) =>
    getStoryPreviews(null, results, { limit }),
)

export function getStoryPreviewsCached(results: PreviewResults) {
  return previewCache({
    results: results.map(({ id, entity_id, story_id, delivery_type }) => ({
      id,
      entity_id,
      story_id,
      delivery_type,
    })),
    limit: getStoryRelatedItemsConfig().preview_limit,
  })
}

type Item = Parameters<typeof getRssFeedItemEmbedsByItems>[0][number]
const embedCache = createSearchCache(
  'news_embeds_anon',
  fillFromPrimary(({ items }: { items: Item[] }) => getRssFeedItemEmbedsByItems(items)),
)
const summaryCache = createSearchCache('news_hn_anon', ({ items }: { items: Item[] }) =>
  getRssFeedItemHackerNewsSummaries(items),
)

function newsItemKeys(items: readonly (Item | null | undefined)[]) {
  return {
    items: items.flatMap(item => (item?.url ? [{ id: item.id, url: { id: item.url.id } }] : [])),
  }
}

function inlineReadBatchSettings() {
  return {
    bookmark_batch_limit: Math.min(
      getBookmarksWorkLimit('set_bookmark_max_targets'),
      getBookmarksWorkLimit('inline_read_batch_size'),
    ),
    bookmark_batch_delay_ms: getBookmarksWorkLimit('inline_read_batch_delay_ms'),
  }
}

export function getNewsListingSidecars(
  currentUser: PrivateUser | null,
  itemsPromise: Promise<readonly (Item | null | undefined)[]>,
  cachePublic: boolean,
) {
  if (!currentUser && cachePublic) {
    const keys = itemsPromise.then(newsItemKeys)
    return {
      rss_feed_item_embeds: keys.then(embedCache),
      rss_feed_item_hacker_news_references: areHackerNewsReferencesVisible()
        ? keys.then(summaryCache)
        : {},
    }
  }
  return {
    ...(currentUser && inlineReadBatchSettings()),
    rss_feed_item_embeds: itemsPromise.then(items =>
      getRssFeedItemEmbedsByItems(
        items.filter(item => item != null),
        {},
        isAdminUser(currentUser) ? 'administrator' : 'public',
      ),
    ),
    rss_feed_item_hacker_news_references: itemsPromise.then(getRssFeedItemHackerNewsSummaries),
  }
}

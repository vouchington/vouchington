import { areHackerNewsReferencesVisible } from './hacker-news-visibility-config.mts'
import { enqueueMissingHackerNewsLookups } from './hacker-news-lookup-enqueue.mts'
import type { QueryOptions } from '@data-stores/psql/types'
import { getHackerNewsUrlIdsByPostIds } from './hacker-news-post-urls.mts'
import {
  getHackerNewsDetailsByEntity,
  getHackerNewsSummariesByEntity,
} from './hacker-news-references.mts'
import type {
  HackerNewsReferenceCounts,
  HackerNewsReferenceDetail,
} from './hacker-news-references-types.mts'

type ItemWithUrl = { id: string; url?: { id: string } | null } | null | undefined

function urlIdsByItemId(items: readonly ItemWithUrl[]): Record<string, string[]> {
  const urlIds: Record<string, string[]> = {}
  for (const item of items) {
    if (item?.url?.id) urlIds[item.id] = [item.url.id]
  }
  return urlIds
}

// Cold detail reads already resolve every URL, including zero-hit targets. Reuse those
// rows for admission so the two consumers cannot race to fill the same cache entries.
function loadDetails(urlIds: Record<string, string[]>, options: QueryOptions) {
  const ids = Object.values(urlIds).flat()
  if (
    options.query ||
    options.client ||
    options.readOnly === false ||
    !areHackerNewsReferencesVisible()
  ) {
    void enqueueMissingHackerNewsLookups(ids)
    return getHackerNewsDetailsByEntity(urlIds, options)
  }
  return getHackerNewsDetailsByEntity(urlIds, options, targets => {
    void enqueueMissingHackerNewsLookups(ids, {}, targets)
  })
}

/**
 * Hacker News counts for list cards of RSS feed items and podcast episodes (one item row each,
 * so one URL each). Items with no references are omitted. Reads are batched for the page.
 */
export function getRssFeedItemHackerNewsSummaries(
  items: readonly ItemWithUrl[],
  options: QueryOptions = {},
): Promise<Record<string, HackerNewsReferenceCounts>> {
  return getHackerNewsSummariesByEntity(urlIdsByItemId(items), options)
}

/** Counts and capped item rows for an RSS feed item or podcast episode detail page. */
export function getRssFeedItemHackerNewsDetails(
  items: readonly ItemWithUrl[],
  options: QueryOptions = {},
): Promise<Record<string, HackerNewsReferenceDetail>> {
  const urlIds = urlIdsByItemId(items)
  return loadDetails(urlIds, options)
}

/** Hacker News counts for post cards. A post's URLs are its link URL and live related URLs. */
export async function getPostHackerNewsSummaries(
  postIds: readonly string[],
  options: QueryOptions = {},
): Promise<Record<string, HackerNewsReferenceCounts>> {
  const urlIds = await getHackerNewsUrlIdsByPostIds(postIds, options)
  return getHackerNewsSummariesByEntity(urlIds, options)
}

/** Counts and capped item rows for a post detail page, deduped across the post's URLs. */
export async function getPostHackerNewsDetails(
  postIds: readonly string[],
  options: QueryOptions = {},
): Promise<Record<string, HackerNewsReferenceDetail>> {
  const urlIds = await getHackerNewsUrlIdsByPostIds(postIds, options)
  return loadDetails(urlIds, options)
}

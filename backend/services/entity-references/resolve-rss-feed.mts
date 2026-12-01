import { getCanonicalRssFeedByAnyCachedBatch } from '@services/entity-fetch'

export type RssFeedReference = { id: string; slug: null }

/** RSS feed ids or feed URLs, in order, through the canonical feed cache. */
export async function resolveRssFeeds(
  references: readonly string[],
): Promise<Array<RssFeedReference | null>> {
  const feeds = await getCanonicalRssFeedByAnyCachedBatch(
    references.map(reference => reference.trim()),
  )
  return feeds.map(feed => (feed ? { id: feed.id, slug: null } : null))
}

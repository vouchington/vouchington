import type { RssFeedItem } from '@/types/rss-feed-items'
import type { NewsCommunityDiscussionUrl } from './community-discussion-types'

export function getRelatedUrls(
  items: RssFeedItem[],
  urlIds: string[],
): NewsCommunityDiscussionUrl[] {
  const urlsById = new Map(items.map(item => [item.url.id, item.url.url]))
  return urlIds.flatMap(id => {
    const url = urlsById.get(id)
    return url ? [{ id, url }] : []
  })
}

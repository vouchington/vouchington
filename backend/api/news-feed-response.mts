import { getNewsListingSidecars } from '@services/stories/news-caches'
import { indexById } from '@modules/utils'
import { rssItemResponse } from '@voucha/api/rss-response'
import { proxyThumbnailUrls } from '@services/rss-feed-items'
import { electionVotesMapToRecord } from '@modules/utils/collections'
import { getRssFeedItemElectionVotesByUser } from '@services/elections-votes/rss-feed-item'
import {
  getPostByAnyCachedBatch,
  getPostMetricsByAnyCachedBatch,
  getRssFeedItemByIdCachedBatch,
  getRssFeedItemElectionByIdCachedBatch,
} from '@services/entity-fetch'
import { labelAndMaskPosts } from '@services/content-provenance'
import { getPostIdsByUrlIds } from '@services/posts/search/get-posts-by-url-ids'
import { getRssFeedPageContent } from '@services/markdown/rss-feed-items'
import type { PrivateUser } from '@services/users/types'

export function newsFeedResponse(
  currentUser: PrivateUser,
  rssFeedItemIds: string[],
  includeContent: boolean | undefined,
  allItemIds = rssFeedItemIds,
  storyPostIds: Record<string, string> = {},
) {
  const itemsPromise = getRssFeedItemByIdCachedBatch(allItemIds)
  // Look up related discussion posts by URL IDs from RSS feed items
  const relatedPostsPromise = itemsPromise.then(async items => {
    const urlIds = [...new Set(items.flatMap(item => (item?.url?.id ? [item.url.id] : [])))]
    const storyPostIdValues = Object.values(storyPostIds)
    if (urlIds.length === 0) return { related_posts_by_url_id: {}, postIds: storyPostIdValues }
    const related_posts_by_url_id = await getPostIdsByUrlIds(currentUser, urlIds)
    const postIds = [
      ...new Set([...Object.values(related_posts_by_url_id).flat(), ...storyPostIdValues]),
    ]
    return { related_posts_by_url_id, postIds }
  })

  const election_votes = itemsPromise.then(async items => {
    const itemIds = items.flatMap(item => (item != null ? [item.id] : []))
    if (itemIds.length === 0) return undefined

    const votes = await getRssFeedItemElectionVotesByUser(currentUser.id, itemIds)
    const votesMap = new Map(votes.map(vote => [vote.entity_id, vote]))
    const record = electionVotesMapToRecord(votesMap)
    return Object.keys(record).length > 0 ? record : undefined
  })
  return {
    election_votes,
    ...getRssFeedPageContent(itemsPromise, rssFeedItemIds, includeContent),
    rss_feed_items: itemsPromise.then(items =>
      indexById(items.map(item => (item == null ? item : rssItemResponse(item)))),
    ),
    rss_feed_item_thumbnail_url: itemsPromise.then(items =>
      proxyThumbnailUrls(items.filter((item): item is NonNullable<typeof item> => item != null)),
    ),
    ...getNewsListingSidecars(currentUser, itemsPromise, false),
    rss_feed_item_elections: getRssFeedItemElectionByIdCachedBatch(allItemIds).then(indexById),
    related_posts_by_url_id: relatedPostsPromise.then(r => r.related_posts_by_url_id),
    posts: relatedPostsPromise.then(r =>
      r.postIds.length > 0
        ? getPostByAnyCachedBatch(r.postIds)
            .then(posts => labelAndMaskPosts(posts, currentUser))
            .then(indexById)
        : {},
    ),
    posts_metrics: relatedPostsPromise.then(r =>
      r.postIds.length > 0 ? getPostMetricsByAnyCachedBatch(r.postIds).then(indexById) : {},
    ),
  }
}

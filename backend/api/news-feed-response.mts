import { getNewsListingSidecars } from '@services/stories/news-caches'
import { indexById } from '@modules/utils'
import { rssFeedItemResponse } from '@services/rss-feed-items/item-response'
import { proxyThumbnailUrls } from '@services/rss-feed-items'
import { electionVotesMapToRecord } from '@modules/utils/collections'
import { getRssFeedItemElectionVotesByUser } from '@services/elections-votes/rss-feed-item'
import {
  getPostByAnyCachedBatch,
  getPostMetricsByAnyCachedBatch,
  getRssFeedItemElectionByIdCachedBatch,
} from '@services/entity-fetch'
import { labelAndMaskPosts } from '@services/content-provenance'
import { getPostIdsByUrlIds } from '@services/posts/search/get-posts-by-url-ids'
import { renderRssFeedItemContentHtml } from '@services/markdown/rss-feed-items'
import type { PrivateUser } from '@services/users/types'
import type { hydrateNewsItems } from '@services/stories/news-item-hydration'

export function newsFeedResponse(
  currentUser: PrivateUser | null,
  { items: itemsPromise, itemIds: itemIdsPromise }: ReturnType<typeof hydrateNewsItems>,
  storyPostIdsPromise: Promise<Record<string, string>> = Promise.resolve({}),
) {
  // Look up related discussion posts by URL IDs from RSS feed items
  const relatedByUrlIdPromise = itemsPromise.then(
    async (items): Promise<Record<string, string[]>> => {
      const urlIds = [...new Set(items.flatMap(item => (item?.url?.id ? [item.url.id] : [])))]
      return urlIds.length === 0 ? {} : getPostIdsByUrlIds(currentUser, urlIds)
    },
  )
  const postIdsPromise = Promise.all([relatedByUrlIdPromise, storyPostIdsPromise]).then(
    ([relatedByUrlId, storyPostIds]) => [
      ...new Set([...Object.values(relatedByUrlId).flat(), ...Object.values(storyPostIds)]),
    ],
  )

  const election_votes = itemsPromise.then(async items => {
    const itemIds = items.flatMap(item => (item != null ? [item.id] : []))
    if (!currentUser || itemIds.length === 0) return undefined

    const votes = await getRssFeedItemElectionVotesByUser(currentUser.id, itemIds)
    const votesMap = new Map(votes.map(vote => [vote.entity_id, vote]))
    const record = electionVotesMapToRecord(votesMap)
    return Object.keys(record).length > 0 ? record : undefined
  })
  return {
    election_votes,
    rss_feed_item_content_html: itemsPromise.then(renderRssFeedItemContentHtml),
    rss_feed_items: itemsPromise.then(items =>
      indexById(items.map(item => (item == null ? item : rssFeedItemResponse(item)))),
    ),
    rss_feed_item_thumbnail_url: itemsPromise.then(items =>
      proxyThumbnailUrls(items.filter((item): item is NonNullable<typeof item> => item != null)),
    ),
    ...getNewsListingSidecars(currentUser, itemsPromise, false),
    rss_feed_item_elections: itemIdsPromise
      .then(itemIds => getRssFeedItemElectionByIdCachedBatch(itemIds))
      .then(indexById),
    related_posts_by_url_id: relatedByUrlIdPromise,
    posts: postIdsPromise.then(postIds =>
      postIds.length > 0
        ? getPostByAnyCachedBatch(postIds)
            .then(posts => labelAndMaskPosts(posts, currentUser))
            .then(indexById)
        : {},
    ),
    posts_metrics: postIdsPromise.then(postIds =>
      postIds.length > 0 ? getPostMetricsByAnyCachedBatch(postIds).then(indexById) : {},
    ),
  }
}

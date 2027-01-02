import type { PrivateUser } from '@services/users/types'
import type { ListItem } from '@services/lists'
import { withListCommentRoots } from '@services/lists/item-row'
import type { PostType } from '@services/posts/types'
import { hydrateNewsItems } from '@services/stories/news-item-hydration'
import { feedBookmarks } from './feed-bookmarks-response.mts'
import { newsFeedResponse } from './news-feed-response.mts'
import { postFeedResponse } from './post-feed-response.mts'

type FeedItem = { item_type: 'post' | 'rss_feed_item'; entity_id: string }

export function listCardsResponse(
  currentUser: PrivateUser | null,
  entries: (ListItem & { root_post_type?: PostType })[],
) {
  const feed = mixedFeedResponse(currentUser, entries)
  return {
    ...feed,
    list_items: Object.fromEntries(entries.map(({ root_post_type, ...item }) => [item.id, item])),
    posts: feed.posts.then(posts => withListCommentRoots(posts, entries)),
  }
}

/** Only hydrate the visible page, excluding pagination lookahead and unavailable entries. */
export function mixedFeedResponse(currentUser: PrivateUser | null, entries: FeedItem[]) {
  const postIds = entries.flatMap(item => (item.item_type === 'post' ? [item.entity_id] : []))
  const newsIds = entries.flatMap(item =>
    item.item_type === 'rss_feed_item' ? [item.entity_id] : [],
  )
  const posts = postFeedResponse(currentUser, postIds)
  const news = newsFeedResponse(currentUser, hydrateNewsItems(newsIds))
  return {
    ...news,
    ...posts,
    // Keep related discussions alongside explicit posts, preferring the latter's previews.
    posts: combineRecords(news.posts, posts.posts),
    posts_metrics: combineRecords(news.posts_metrics, posts.posts_metrics),
    ...(currentUser &&
      feedBookmarks(currentUser, { posts: posts.posts, rss_feed_items: news.rss_feed_items })),
    election_votes: currentUser
      ? combineRecords(news.election_votes, posts.election_votes)
      : undefined,
  }
}

async function combineRecords<T, U>(first: Promise<T>, second: Promise<U>) {
  const [left, right] = await Promise.all([first, second])
  return { ...left, ...right }
}

import { mergePageResultsById, mergeRecords } from '@ts-shared/utils/collections'
import type { RssFeedItemsFeedResponseBody, StoryPageResponse } from '@/types/rss-feed-items'
import { mergeSidecars } from './news-item-cluster-projection'

export function mergeClusterPages(
  pages: RssFeedItemsFeedResponseBody[],
  feedPages: RssFeedItemsFeedResponseBody[],
  continuationPages: StoryPageResponse[],
) {
  return {
    allBookmarks: mergeSidecars(feedPages, continuationPages, page => page.bookmarks),
    allElectionVotes: mergeSidecars(feedPages, continuationPages, page => page.election_votes),
    allElections: mergeSidecars(feedPages, continuationPages, page => page.rss_feed_item_elections),
    allContentHtml: mergeSidecars(
      feedPages,
      continuationPages,
      page => page.rss_feed_item_content_html ?? {},
    ),
    allItems: mergeSidecars(feedPages, continuationPages, page => page.rss_feed_items),
    allPosts: mergeSidecars(feedPages, continuationPages, page => page.posts),
    allRelatedPostsByUrlId: mergeSidecars(
      feedPages,
      continuationPages,
      page => page.related_posts_by_url_id,
    ),
    allResults: mergePageResultsById(pages),
    allStories: mergeRecords(feedPages, page => page.stories ?? {}),
    allStoryPostIds: mergeSidecars(feedPages, continuationPages, page => page.story_post_ids),
    allThumbnailUrls: mergeSidecars(
      feedPages,
      continuationPages,
      page => page.rss_feed_item_thumbnail_url,
    ),
    allEmbeds: mergeSidecars(feedPages, continuationPages, page => page.rss_feed_item_embeds),
    allUsers: mergeRecords(feedPages, page => page.users ?? {}),
    allHackerNewsReferences: mergeSidecars(
      feedPages,
      continuationPages,
      page => page.rss_feed_item_hacker_news_references ?? {},
    ),
  }
}

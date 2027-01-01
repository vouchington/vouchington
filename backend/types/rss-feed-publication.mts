import type { RssPostType } from '@ts-shared/feed-capabilities'

/**
 * Our own feeds that one change can alter. `posts` and `news` are the unfiltered feeds. Each other
 * scope is the feed of one entity, and a post scope also covers that entity's feed of one post type.
 */
export type RssFeedPublicationTarget =
  | { scope: 'posts' | 'news' }
  | { scope: 'posts_user' | 'posts_topic'; id: string; postType: RssPostType }
  | { scope: 'news_source_topic' | 'news_category_topic'; id: string }

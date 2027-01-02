import { isUsername, isSlug } from '@modules/utils/slugs'
import { USERNAME_MAX_LENGTH } from '@ts-shared/utils/validation-core'
import { VALID_RSS_POST_TYPES, isCatalogValue } from '@ts-shared/feed-capabilities'
import { getPublishedFeedUrl } from './feed-links.mts'

export const publishedUrls = {
  posts: () => [getPublishedFeedUrl('/rss/posts')],
  news: () => [getPublishedFeedUrl('/rss/news')],
  postFeeds(entity: { user: string } | { topics: string }, postType?: string) {
    const urls = [getPublishedFeedUrl('/rss/posts', entity)]
    if (postType) urls.push(getPublishedFeedUrl('/rss/posts', { ...entity, post_type: postType }))
    return urls
  },
  source: (slug: string) => [
    getPublishedFeedUrl('/rss/news', { topics: slug }),
    getPublishedFeedUrl('/rss/news', { sources: slug }),
  ],
  category: (slug: string) => [getPublishedFeedUrl('/rss/news', { category_topic: slug })],
}

// Compare the entire original URL, including parameter order and encoding. No entity lookup
// before rate limiting: anyone can request these shapes, so they still need a shared ceiling.
export function matchesPublishedUrl(url: string): boolean {
  const parsed = URL.parse(url)
  if (!parsed) return false
  const params = parsed.searchParams
  const topics = params.get('topics')
  if (parsed.pathname === '/rss/posts') {
    const type = params.get('post_type')
    if (type !== null && !isCatalogValue(VALID_RSS_POST_TYPES, type)) return false
    const user = params.get('user')
    if (user && user.length <= USERNAME_MAX_LENGTH && isUsername(user))
      return publishedUrls.postFeeds({ user }, type ?? undefined).includes(url)
    if (topics && isSlug(topics))
      return publishedUrls.postFeeds({ topics }, type ?? undefined).includes(url)
    return publishedUrls.posts().includes(url)
  }
  if (parsed.pathname !== '/rss/news') return false
  const source = topics ?? params.get('sources')
  if (source && isSlug(source)) return publishedUrls.source(source).includes(url)
  const category = params.get('category_topic')
  if (category && isSlug(category)) return publishedUrls.category(category).includes(url)
  return publishedUrls.news().includes(url)
}

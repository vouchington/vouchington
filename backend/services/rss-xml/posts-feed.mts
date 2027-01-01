import { getPublicRssPostSnapshotsCached } from '@services/posts/public-rss-snapshots'
import { getPostIdsCached } from '@services/entity-fetch/search-caches'
import { getTopicByAnyCachedBatch, getUserPublicByAnyCached } from '@services/entity-fetch'
import { getPostPagePath } from '@ts-shared/utils/post-paths'
import { SITEMAP_CONFIG } from '@voucha/config/sitemaps'
import { buildRssXml, type RssChannel, type RssItem } from './xml-builder.mts'
import { getPostsWebsubLinks } from './websub/feed-links.mts'
import { renderPostDescriptions } from './posts-feed-descriptions.mts'
import type { Post } from '@services/posts/types'
import createHttpError from 'http-errors'
import onError from '@modules/on-error'
import { VALID_RSS_POST_TYPES, isCatalogValue } from '@ts-shared/feed-capabilities'
import { decodePostSearchCursor } from '@services/posts/search/get-ids-page-info'
import { validateTopicSearchTerms } from '@services/search-params'

export interface PostsFeedOptions {
  topicSlugs?: string[]
  postType?: string
  username?: string
  limit?: number
  after?: string
  apiKey?: string
}

function buildPostLink(post: Post, baseUrl: string): string {
  return baseUrl + getPostPagePath(post.post_type, post.slug ?? post.id)
}

function buildChannelTitle(options: PostsFeedOptions, topicNames: string[]): string {
  if (options.username) {
    return `Posts by @${options.username}`
  }
  if (topicNames.length > 0) {
    return `${topicNames.join(', ')} - Posts`
  }
  return 'Latest Posts'
}

function buildChannelDescription(options: PostsFeedOptions, topicNames: string[]): string {
  if (options.username) {
    return `Recent posts by @${options.username}`
  }
  if (topicNames.length > 0) {
    return `Recent posts in ${topicNames.join(', ')}`
  }
  return 'Recent posts'
}

export async function buildPostsRssFeed(options: PostsFeedOptions): Promise<string> {
  try {
    return await buildPostsRssFeedImpl(options)
  } catch (err) {
    if (!err || typeof err !== 'object' || !('status' in err)) {
      onError(err instanceof Error ? err : new Error(String(err)))
    }
    throw err
  }
}

async function buildPostsRssFeedImpl(options: PostsFeedOptions): Promise<string> {
  const { topicSlugs, postType, username, limit = 25, after } = options
  const baseUrl = SITEMAP_CONFIG.BASE_URL

  // Invalid cursors remain errors even when a username or topic resolves to no posts.
  decodePostSearchCursor({ after }, 'new', false)
  validateTopicSearchTerms({ topicSlugs }, ['topicSlugs'])

  if (postType !== undefined && !isCatalogValue(VALID_RSS_POST_TYPES, postType)) {
    throw createHttpError(400, 'invalid post_type')
  }

  // Look up user if username provided
  let userId: string | undefined
  let canonicalUsername: string | null | undefined
  if (username) {
    const user = await getUserPublicByAnyCached(username)
    if (!user) {
      const channel: RssChannel = {
        title: `Posts by @${username}`,
        link: baseUrl,
        description: `No posts found for @${username}`,
      }
      return buildRssXml(channel, [])
    }
    userId = user.id
    canonicalUsername = user.username
  }

  // Look up topics if topicSlugs provided
  const topicIds: string[] = []
  const topicNames: string[] = []
  const canonicalSlugs: string[] = []
  if (topicSlugs && topicSlugs.length > 0) {
    const topicLookups = await getTopicByAnyCachedBatch(topicSlugs)
    for (const topic of topicLookups) {
      if (topic) {
        topicIds.push(topic.id)
        topicNames.push(topic.name)
        canonicalSlugs.push(topic.slug)
      }
    }
    // If all slugs were invalid, return empty feed rather than all posts
    if (topicIds.length === 0) {
      const channel: RssChannel = {
        title: buildChannelTitle(options, []),
        link: baseUrl,
        description: buildChannelDescription(options, []),
        lastBuildDate: new Date(),
      }
      return buildRssXml(channel, [])
    }
  }

  const postTypes =
    postType !== undefined
      ? ([postType] as Post['post_type'][])
      : ([...VALID_RSS_POST_TYPES] as Post['post_type'][])

  const { results, page_info } = await getPostIdsCached({
    related_topic_ids: topicIds.length > 0 ? topicIds : undefined,
    post_types: postTypes,
    user_id: userId,
    time_range: 'all',
    sort: 'new',
    limit,
    after,
  })
  const nextLink =
    page_info.has_next_page && page_info.end_cursor
      ? buildPostsNextLink(options, page_info.end_cursor, baseUrl)
      : undefined

  const websub = getPostsWebsubLinks(options, canonicalSlugs, canonicalUsername)

  if (results.length === 0) {
    const channel: RssChannel = {
      title: buildChannelTitle(options, topicNames),
      link: baseUrl,
      description: buildChannelDescription(options, topicNames),
      lastBuildDate: new Date(),
      nextLink,
      websub,
    }
    return buildRssXml(channel, [])
  }

  // Public content and eligibility stay together even when the raw entity cache changes.
  const validPosts = await getPublicRssPostSnapshotsCached({ postIds: results.map(r => r.id) })

  // Render markdown to HTML, partitioned by admin status
  const descriptions = await renderPostDescriptions(validPosts)

  const rssItems: RssItem[] = validPosts.map((post, i) => ({
    title: post.title || 'Untitled',
    link: buildPostLink(post, baseUrl),
    description: descriptions[i] ?? '',
    pubDate: post.created_at,
    guid: post.id,
    categories: post.post_related_topics?.map(t => t.name) ?? [],
  }))

  const channel: RssChannel = {
    title: buildChannelTitle(options, topicNames),
    link: baseUrl,
    description: buildChannelDescription(options, topicNames),
    lastBuildDate: new Date(),
    nextLink,
    websub,
  }

  return buildRssXml(channel, rssItems)
}

function buildPostsNextLink(options: PostsFeedOptions, cursor: string, baseUrl: string): string {
  const url = new URL('/rss/posts', baseUrl)
  if (options.topicSlugs?.length) url.searchParams.set('topics', options.topicSlugs.join(','))
  if (options.postType) url.searchParams.set('post_type', options.postType)
  if (options.username) url.searchParams.set('user', options.username)
  if (options.apiKey) url.searchParams.set('apikey', options.apiKey)
  url.searchParams.set('after', cursor)
  return url.toString()
}

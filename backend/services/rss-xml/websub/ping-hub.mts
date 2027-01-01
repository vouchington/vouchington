import { getTopicByAnyCachedBatch, getUserPublicByAnyCached } from '@services/entity-fetch'
import { cancelResponseBody, fetchWithTimeout, handleHttpErrors } from '@modules/utils/http'
import { CRAWLER_USER_AGENT } from '@voucha/config'
import type { RssFeedPublicationTarget } from '@voucha/types/rss-feed-publication'
import createHttpError from 'http-errors'
import { validateUrl } from 'ssrf-guard/node'
import { getPublisherHubUrl } from './config.mts'
import { getPublishedFeedUrl } from './feed-links.mts'

const REQUEST_TIMEOUT_MS = 10_000

/** Tells the hub which feed URLs changed. The hub then fetches them itself. */
export async function pingHubForFeed(
  target: RssFeedPublicationTarget,
): Promise<{ pinged: string[] }> {
  const hubUrl = getPublisherHubUrl()
  if (hubUrl === null) return { pinged: [] }
  const feedUrls = await getTargetFeedUrls(target)
  if (feedUrls.length > 0) await postPing(hubUrl, feedUrls)
  return { pinged: feedUrls }
}

async function getTargetFeedUrls(target: RssFeedPublicationTarget): Promise<string[]> {
  switch (target.scope) {
    case 'posts':
      return [getPublishedFeedUrl('/rss/posts')]
    case 'news':
      return [getPublishedFeedUrl('/rss/news')]
    case 'posts_user': {
      const user = (await getUserPublicByAnyCached(target.id))?.username
      if (!user) return []
      return [
        getPublishedFeedUrl('/rss/posts', { user }),
        getPublishedFeedUrl('/rss/posts', { user, post_type: target.postType }),
      ]
    }
    case 'posts_topic': {
      const topics = await getTopicSlug(target.id)
      if (!topics) return []
      return [
        getPublishedFeedUrl('/rss/posts', { topics }),
        getPublishedFeedUrl('/rss/posts', { topics, post_type: target.postType }),
      ]
    }
    case 'news_source_topic': {
      const slug = await getTopicSlug(target.id)
      if (!slug) return []
      return [
        getPublishedFeedUrl('/rss/news', { topics: slug }),
        getPublishedFeedUrl('/rss/news', { sources: slug }),
      ]
    }
    case 'news_category_topic': {
      const slug = await getTopicSlug(target.id)
      return slug ? [getPublishedFeedUrl('/rss/news', { category_topic: slug })] : []
    }
  }
}

async function getTopicSlug(topicId: string): Promise<string | undefined> {
  const [topic] = await getTopicByAnyCachedBatch([topicId])
  return topic?.slug
}

// The connection is pinned to the validated addresses, and fetchWithTimeout never follows redirects.
/* no-mistakes: integration=http */
async function postPing(hubUrl: string, feedUrls: string[]): Promise<void> {
  const resolvedAddresses = await validateUrl(hubUrl)
  const body = new URLSearchParams({ 'hub.mode': 'publish' })
  for (const feedUrl of feedUrls) body.append('hub.url', feedUrl)
  const { response } = await fetchWithTimeout({
    url: hubUrl,
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': CRAWLER_USER_AGENT,
    },
    body: body.toString(),
    requestTimeoutMs: REQUEST_TIMEOUT_MS,
    responseTimeoutMs: REQUEST_TIMEOUT_MS,
    resolvedAddresses,
  })
  handleHttpErrors({ response, url: hubUrl })
  cancelResponseBody(response)
  if (!response.ok) {
    // A redirect is not an HTTP error status, so it is reported as a bad gateway.
    const status = response.status < 400 ? 502 : response.status
    throw createHttpError(status, `Hub answered with status ${response.status}`)
  }
}

import http from 'node:http'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import {
  createTestUser,
  insertEntityRelation,
  insertTestRssFeed,
  insertTestTopic,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { listenOnLoopbackEphemeralPort } from '@voucha/test-helpers/ephemeral-listener'
import { rejectPostgresReadForTest } from '@voucha/test-helpers/injected-failures'
import {
  withTrackedPostgresCheckouts,
  type TrackedCheckouts,
} from '@voucha/test-helpers/postgres-checkouts'
import type { PrivateUser } from '@services/users/types'
import app, { createApiRequestGuardedListener } from '../../app.mts'

describe('synchronous follow exports', () => {
  let user: PrivateUser
  const suffix = Math.random().toString(36).slice(2)
  const topics = ['b', 'a'].map(letter => ({
    name: `Export ${letter} ${suffix}`,
    slug: `export-${letter}-${suffix}`,
    topic_type: 'topic',
  }))
  const feeds = ['b', 'a'].map(letter => ({
    title: `Feed ${letter}`,
    rss_feed_url: `https://export-${letter}-${suffix}.example.com/feed.xml`,
    feed_type: 'article',
    topic_name: `Export ${letter} ${suffix}`,
    topic_slug: `export-${letter}-${suffix}`,
    home_page_url: `https://home-${letter}-${suffix}.example.com/`,
  }))
  const [bTopic, aTopic] = topics
  const [bFeed, aFeed] = feeds

  beforeAll(async () => {
    user = await createTestUser()
    for (const [index, topic] of topics.entries()) {
      const topicId = await insertTestTopic({
        name: topic.name,
        slug: topic.slug,
        createdById: user.id,
      })
      await insertEntityRelation('relation__user__follow__topic', user.id, topicId)
      const feedId = await insertTestRssFeed({
        topicId,
        title: feeds[index]!.title,
        rssFeedUrl: feeds[index]!.rss_feed_url,
        homePageUrl: feeds[index]!.home_page_url,
      })
      await insertEntityRelation('relation__user__follow__rss_feed', user.id, feedId)
    }
  })

  it.each([
    ['/api/v1/my/export/rss-feeds?format=json', () => JSON.stringify({ results: [aFeed, bFeed] })],
    [
      '/api/v1/my/export/rss-feeds?format=csv',
      () =>
        `title,url,feed_type,home_page_url,topic\n${[aFeed!, bFeed!]
          .map(
            feed =>
              `${feed.title},${feed.rss_feed_url},article,${feed.home_page_url},${feed.topic_name}\n`,
          )
          .join('')}`,
    ],
    [
      '/api/v1/my/export/rss-feeds',
      () =>
        `<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0">\n  <head>\n    <title>RSS Feed Export</title>\n  </head>\n  <body>\n${[
          aFeed!,
          bFeed!,
        ]
          .map(
            feed =>
              `    <outline text="${feed.title}" xmlUrl="${feed.rss_feed_url}" htmlUrl="${feed.home_page_url}" type="rss" />\n`,
          )
          .join('')}  </body>\n</opml>\n`,
    ],
    ['/api/v1/my/export/topics', () => JSON.stringify({ results: [aTopic, bTopic] })],
    ['/api/v1/my/export/topics?download=1', () => JSON.stringify([aTopic, bTopic])],
  ])('holds no connection while writing %s', async (path, expectedBody) => {
    await downloadWithTrackedCheckouts(user, path, ({ response, heldAtWrite, checkouts }) => {
      expect(response.status).toBe(200)
      expect(response.text).toBe(expectedBody())
      expect(checkouts.total()).toBeGreaterThan(0)
      expect(heldAtWrite.length).toBeGreaterThan(0)
      expect(Math.max(...heldAtWrite)).toBe(0)
    })
  })

  it.each([
    ['/api/v1/my/export/rss-feeds?format=json', 'exportUserRssFeeds */'],
    ['/api/v1/my/export/rss-feeds?format=csv', 'exportUserRssFeeds */'],
    ['/api/v1/my/export/rss-feeds', 'exportUserRssFeeds */'],
    ['/api/v1/my/export/topics', 'exportUserTopics */'],
    ['/api/v1/my/export/topics?download=1', 'exportUserTopics */'],
  ])('answers 500 when the rows of %s cannot be read', async (path, marker) => {
    const restore = rejectPostgresReadForTest(marker, new Error('injected export read failure'))
    try {
      const request = createRequest()
      await request.authenticateAs(user)

      const response = await request.get(path).expect(500)

      expect(response.headers['content-disposition']).toBeUndefined()
    } finally {
      restore()
    }
  })
})

/**
 * Serve one download from a listener opened inside the tracked context, so the route's pool
 * checkouts are attributed to it, and record how many it holds at each response write.
 */
async function downloadWithTrackedCheckouts(
  user: PrivateUser,
  path: string,
  assertDownload: (download: {
    response: { status: number; text: string }
    heldAtWrite: number[]
    checkouts: TrackedCheckouts
  }) => void,
): Promise<void> {
  await withTrackedPostgresCheckouts(async checkouts => {
    const recordHeld = vi.fn<(held: number) => void>()
    const listener = createApiRequestGuardedListener(app.callback())
    const server = http.createServer((req, res) => {
      const write = res.write
      vi.spyOn(res, 'write').mockImplementation(((...args: Parameters<typeof write>) => {
        recordHeld(checkouts.held())
        return Reflect.apply(write, res, args)
      }) as typeof write)
      return listener(req, res)
    })
    const address = await listenOnLoopbackEphemeralPort(server)
    try {
      const request = createRequest(address)
      await request.authenticateAs(user)
      // Compression would buffer these few rows until the query had finished.
      const response = await request.get(path).set('Accept-Encoding', 'identity')
      assertDownload({ response, heldAtWrite: recordHeld.mock.calls.flat(), checkouts })
    } finally {
      server.closeAllConnections()
      server.close()
    }
  })
}

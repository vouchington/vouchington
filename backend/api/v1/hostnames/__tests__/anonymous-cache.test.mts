import { countCapturedQueriesByAnnotation } from '@voucha/test-helpers/query-capture'
import { describe, expect, it } from 'vitest'
import { createTestUser, insertTestTopic, insertTestRssFeed } from '@voucha/test-helpers'
import { isolateAnonymousCache } from '@voucha/test-helpers/api/capture-route-queries'

describe('anonymous hostname lists', () => {
  it('reuses hostname browse and detail lists', async () => {
    const marker = crypto.randomUUID()
    const hostname = `cache-${marker}.example.com`
    const user = await createTestUser()
    const topicId = await insertTestTopic({ name: marker, slug: marker, createdById: user.id })
    await insertTestRssFeed({
      topicId,
      title: marker,
      homePageUrl: `https://${hostname}/home`,
      rssFeedUrl: `https://${hostname}/feed.xml`,
    })
    const browse = `/api/v1/hostnames?query=${hostname}`
    using anonymous = isolateAnonymousCache()
    const { cold: coldBrowse, warm: warmBrowse } = await anonymous.captureRoutePair(browse)
    const hostnameId = coldBrowse.response.body.results[0].id
    const detail = `/api/v1/hostnames/${hostnameId}`
    const { cold: coldDetail, warm: warmDetail } = await anonymous.captureRoutePair(detail)
    expect(warmBrowse.response.body).toEqual(coldBrowse.response.body)
    expect(warmDetail.response.body).toEqual(coldDetail.response.body)
    for (const annotation of ['searchUrlHostnames', 'getTopUrlsByHostnameIds']) {
      expect(countCapturedQueriesByAnnotation(coldBrowse.queries, annotation)).toBe(1)
      expect(countCapturedQueriesByAnnotation(warmBrowse.queries, annotation)).toBe(0)
    }
    for (const annotation of ['searchUrls', 'searchRssFeeds']) {
      expect(countCapturedQueriesByAnnotation(coldDetail.queries, annotation)).toBe(1)
      expect(countCapturedQueriesByAnnotation(warmDetail.queries, annotation)).toBe(0)
    }
  })
})

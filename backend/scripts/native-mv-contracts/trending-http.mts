import assert from 'node:assert/strict'
import { v7 } from 'uuid'
import { refreshMaterializedView } from '@data-stores/psql/migrate'
import { getExternalFetch } from '@modules/utils/http'
import { encodeCursor } from '@modules/pagination'
import { createDeviceAndSessionTokens } from '@services/jwt-session'
import { getRssFeedsByIdBatch } from '@services/rss-feeds/get-batch'
import { updateRssFeedById } from '@services/rss-feeds/update'
import { listLandingCardLinks } from '../../md/landing-cards.mts'
import app, { createApiRequestGuardedListener } from '../../api/app.mts'
import '../../api/index.mts'
import { withOwnedApiServer } from '../../test-helpers/api-query-options-server.mts'
import { withRequestQueryProfileGuard } from '../../test-helpers/api/request-query-profile-violations.mts'
import { insertEntityRelation } from '../../test-helpers/entities/entity-relations.mts'
import { createTestUserDirect } from '../../test-helpers/entities/users-direct.mts'
import { createNativeTrendingFeed } from '../../test-helpers/native-trending-rss-feeds.mts'

interface TrendingHttpBody {
  results: Array<{ id: string }>
  page_info: { has_next_page: boolean; end_cursor: string | null }
}

function boundaryAfter(feedId: string): string {
  const hex = (BigInt(`0x${feedId.replaceAll('-', '')}`) + 1n).toString(16).padStart(32, '0')
  const parts = [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ]
  return encodeCursor({ id: parts.join('-'), score: 3 })
}

async function verifyOrdinaryReadProfileThreshold(
  feedId: string,
  requestFetch: ReturnType<typeof getExternalFetch>,
): Promise<void> {
  async function requestWithBatchReads(count: number): Promise<void> {
    await withRequestQueryProfileGuard(() =>
      withOwnedApiServer(
        (_request, response) => {
          void (async () => {
            const readAndAssertSeededFeed = async () => {
              const [feed] = await getRssFeedsByIdBatch([feedId])
              assert.equal(feed?.id, feedId)
            }
            await readAndAssertSeededFeed()
            if (count === 2) await readAndAssertSeededFeed()
            // oxlint-disable-next-line promise/prefer-catch -- A response.end failure must not trigger a second response write.
          })().then(
            () => response.end(),
            (err: unknown) => {
              response.statusCode = 500
              response.end(err instanceof Error ? err.message : String(err))
            },
          )
        },
        app,
        async address => {
          const host = address.host === '::1' ? '[::1]' : address.host
          const response = await requestFetch(
            `http://${host}:${address.port}/api/v1/rss-feeds?sort=trending`,
          )
          const body = await response.text()
          assert.equal(response.status, 200, body)
        },
      ),
    )
  }

  await requestWithBatchReads(1)
  await assert.rejects(requestWithBatchReads(2), /getRssFeedsByIdBatch \(x2\)/)
}

/** Real HTTP route and populated MV assertions moved from backend-data-stores Vitest. */
export async function checkTrendingHttpContracts(): Promise<void> {
  const admin = await createTestUserDirect({ administrator: true, withEmail: true })
  const feedIds = await Promise.all(
    Array.from({ length: 4 }, () => createNativeTrendingFeed(0, admin.id)),
  )
  const [trendingId, hiddenId, secondaryId, videoId] = feedIds.toSorted().toReversed()
  assert.ok(trendingId && hiddenId && secondaryId && videoId)
  const videoTitle = `Native Trending Channel ${crypto.randomUUID()}`
  const requestFetch = getExternalFetch()
  await verifyOrdinaryReadProfileThreshold(trendingId, requestFetch)
  await Promise.all([
    updateRssFeedById(hiddenId, { discoverable: false }),
    updateRssFeedById(secondaryId, { feed_type: 'podcast', title: null }),
    updateRssFeedById(videoId, { feed_type: 'video', title: videoTitle }),
  ])
  for (const feedId of [trendingId, hiddenId, secondaryId, videoId]) {
    await insertEntityRelation('relation__user__follow__rss_feed', admin.id, feedId)
  }
  await refreshMaterializedView('mv_trending_rss_feeds')

  const userAgent = `VouchaNativeMv/${crypto.randomUUID()}`
  const { deviceToken, sessionToken } = await createDeviceAndSessionTokens({
    did: v7(),
    uid: admin.id,
    deviceContext: { user_agent: userAgent },
  })
  const cookie = `dt=${deviceToken.token}; st=${sessionToken.token}`
  let requestCounter = 0

  await withRequestQueryProfileGuard(() =>
    withOwnedApiServer(createApiRequestGuardedListener(app.callback()), app, async address => {
      const host = address.host === '::1' ? '[::1]' : address.host
      const origin = `http://${host}:${address.port}`
      async function getTrending(
        query: Record<string, string | number>,
        authenticated = false,
      ): Promise<{ body: TrendingHttpBody; headers: Headers }> {
        const url = new URL('/api/v1/rss-feeds', origin)
        url.searchParams.set('sort', 'trending')
        for (const [key, value] of Object.entries(query)) url.searchParams.set(key, String(value))
        requestCounter += 1
        const headers: Record<string, string> = {
          'user-agent': userAgent,
          'x-forwarded-for': `2001:db8:${(process.pid & 0xffff).toString(16)}:${requestCounter.toString(16)}::1`,
          'x-voucha-client': 'web',
          'x-voucha-platform': 'web',
          'x-voucha-app-version': 'test',
        }
        if (process.env.CF_WORKER_SECRET)
          headers['x-cf-worker-secret'] = process.env.CF_WORKER_SECRET
        if (authenticated) {
          headers.cookie = cookie
          headers['sec-fetch-site'] = 'same-origin'
        }
        const response = await requestFetch(url, { headers })
        if (response.status !== 200) {
          throw new Error(
            `${url.pathname}${url.search}: HTTP ${response.status}: ${await response.text()}`,
          )
        }
        return { body: (await response.json()) as TrendingHttpBody, headers: response.headers }
      }

      for (const timeRange of ['week', 'month']) {
        const unscoped = await getTrending({ time_range: timeRange })
        assert.ok(Array.isArray(unscoped.body.results))
        assert.equal(unscoped.headers.get('cache-control'), 'public')
        const owned = await getTrending({ time_range: timeRange, after: boundaryAfter(trendingId) })
        assert.equal(owned.body.results[0]?.id, trendingId)
      }

      const podcasts = await getTrending({ feed_type: 'podcast', limit: 25 })
      const podcastIds = podcasts.body.results.map(row => row.id)
      assert.ok(podcastIds.includes(secondaryId))
      assert.ok(!podcastIds.includes(trendingId))

      const podcastLinks = await listLandingCardLinks({ kind: 'podcasts' }, key => key)
      assert.ok(podcastLinks.length > 0 && podcastLinks.length <= 3)
      for (const link of podcastLinks) assert.match(link, /^- \[.+\]\(https?:.+\/latest\)$/)
      // A feed can have no title. Its link then uses the name of its topic.
      assert.ok(podcastLinks.some(link => link.startsWith('- [Native Trending Feed Topic ')))
      const channelLinks = await listLandingCardLinks({ kind: 'channels' }, key => key)
      assert.ok(channelLinks.length > 0 && channelLinks.length <= 3)
      for (const link of channelLinks) assert.match(link, /^- \[.+\]\(https?:.+\/latest\)$/)
      assert.ok(channelLinks.some(link => link.startsWith(`- [${videoTitle}](`)))
      assert.ok(!channelLinks.some(link => podcastLinks.includes(link)))

      const ownedBoundary = boundaryAfter(trendingId)
      const large = await getTrending({ limit: 25, after: ownedBoundary }, true)
      const largeIds = large.body.results.map(row => row.id)
      assert.ok(largeIds.includes(trendingId))
      assert.ok(!largeIds.includes(hiddenId))
      assert.equal(large.headers.get('cache-control'), 'private, no-store')
      const enabled = await getTrending({ limit: 1, after: ownedBoundary }, true)
      assert.equal(enabled.body.results[0]?.id, trendingId)
      const hidden = await getTrending({ limit: 1, after: boundaryAfter(hiddenId) }, true)
      assert.equal(hidden.body.results.length, 1)
      assert.notEqual(hidden.body.results[0]?.id, hiddenId)

      const first = await getTrending({ limit: 1, after: ownedBoundary }, true)
      assert.equal(first.body.results[0]?.id, trendingId)
      assert.equal(first.body.results.length, 1)
      assert.equal(first.body.page_info.has_next_page, true)
      const cursor = first.body.page_info.end_cursor
      assert.ok(cursor)
      const second = await getTrending({ limit: 1, after: cursor }, true)
      assert.notEqual(second.body.results[0]?.id, first.body.results[0]?.id)
      assert.equal(second.body.results.length, 1)
      const ownedSecondary = await getTrending(
        { limit: 1, after: boundaryAfter(secondaryId) },
        true,
      )
      assert.equal(ownedSecondary.body.results[0]?.id, secondaryId)

      // The snapshot still ranks this feed as a podcast until the next refresh.
      await updateRssFeedById(secondaryId, { feed_type: 'video' })
      for (const feedType of ['podcast', 'video']) {
        const changed = await getTrending({ feed_type: feedType, limit: 24 }, true)
        assert.ok(!changed.body.results.some(row => row.id === secondaryId))
      }
      assert.ok(![first.body.results[0]?.id, second.body.results[0]?.id].includes(hiddenId))
    }),
  )
}

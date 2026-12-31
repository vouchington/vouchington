import { runHackerNewsReadmissionScenarios } from './hacker-news-readmission.mts'
import { withRollbackFixture } from './rollback-fixture.mts'
import { write } from '@data-stores/psql'
import { buildHackerNewsPostUrlsSql } from '@services/urls/hacker-news-post-urls'
import { readPostSearchQuery } from './read-post-search-query.mts'
import { postsWorkConfig } from '@services/posts/work-limits'
import { partitionIndexLeaves } from '../partition-index-leaves.mts'
import { searchRssFeedItems } from '@services/rss-feed-items/search'
import { getRssFeedItemFeedIds } from '@services/feeds'
import { getPrivateUserByIdOrSlug } from '@services/users'
import { runAndCapture } from '../run-support.mts'
import { registerScenarioContract } from '../plan-expectations.mts'
import { SEEDED_ROWS_BY_RELATION } from '../plan-seeded-rows.mts'
import {
  seedHackerNewsFilterFixture,
  setHackerNewsFilterDensity,
} from '../seed-data/hacker-news-filter.mts'
import { verifyHackerNewsFilterFixtureTruth } from '../seed-data/hacker-news-filter-checks.mts'

const POST_COUNT = 20_000
const RSS_COUNT = 5_000
// Reserve room for bounded runtime posts outside the seed ledger.
const POST_SEED_BOUND = SEEDED_ROWS_BY_RELATION.posts! + POST_COUNT + 16
const RSS_SEED_BOUND = SEEDED_ROWS_BY_RELATION.rss_feed_items! + RSS_COUNT

/** Real flag-filter plans for anonymous, signed-in and admin search, plus feed windows. */
export async function runHackerNewsFilterScenarios(): Promise<void> {
  try {
    await withRollbackFixture(async seed => {
      const fixture = await seedHackerNewsFilterFixture(seed, {
        postCount: POST_COUNT,
        rssCount: RSS_COUNT,
      })
      const captureOptions = { decisionInstant: fixture.decisionInstant }
      await postsWorkConfig.waitForInitialization()
      const hackerNewsHotLeaves = await partitionIndexLeaves(
        'idx_posts__hacker_news_references__stable_hot_rank__id',
      )
      const user = await getPrivateUserByIdOrSlug(fixture.actorId)
      if (!user) throw new Error('Hacker News feed fixture user is missing')
      for (const density of ['low', 'high'] as const) {
        await setHackerNewsFilterDensity(seed, fixture, density === 'high')
        await verifyHackerNewsFilterFixtureTruth(seed, fixture, buildHackerNewsPostUrlsSql)
        await seed(
          '/* analyzeHackerNewsFilterFixture */ ANALYZE posts,rss_feed_items,url_hacker_news_totals,relation__post__related__url',
        )
        const viewers = [
          { suffix: '', user: undefined },
          { suffix: '-member', user },
          { suffix: '-admin', user: { ...user, roles: ['administrator'] } },
        ]
        for (const viewer of viewers) {
          for (const sort of ['new', 'best', 'hot'] as const) {
            for (const timeRange of ['1m', '1y', 'all'] as const) {
              const id = `hacker-news-posts-${sort}-${timeRange}-${density}${viewer.suffix}`
              const boundedHot = sort === 'hot'
              registerScenarioContract(id, {
                seededRows: { posts: POST_SEED_BOUND, rss_feed_items: RSS_SEED_BOUND },
                expectations: [
                  { kind: 'queryBinds', token: 'posts.has_hacker_news_references' },
                  ...(boundedHot
                    ? [{ kind: 'queryBinds' as const, token: 'hackerNewsHotWindow' }]
                    : []),
                  ...(boundedHot
                    ? [
                        {
                          kind: 'usesIndexes' as const,
                          indexes: hackerNewsHotLeaves,
                          anyOf: true,
                        },
                      ]
                    : []),
                  {
                    kind: 'maxProcessedRows',
                    relation: 'posts',
                    // The hot walk stops on the stable-rank index; other sorts use the id or score index.
                    max: 2000,
                  },
                ],
                crossPartition: {
                  posts: 'HN searches may span UUIDv7 post ranges within the selected window.',
                },
              })
              await runAndCapture(
                id,
                () =>
                  readPostSearchQuery(viewer.user, {
                    has_hacker_news_references: true,
                    time_range: timeRange,
                    sort,
                    limit: 26,
                  }),
                undefined,
                undefined,
                captureOptions,
              )
            }
          }
        }
        const id = `hacker-news-rss-new-all-${density}`
        registerScenarioContract(id, {
          seededRows: { posts: POST_SEED_BOUND, rss_feed_items: RSS_SEED_BOUND },
          expectations: [
            { kind: 'queryBinds', token: 'rss_feed_items.has_hacker_news_references' },
            { kind: 'maxProcessedRows', relation: 'rss_feed_items', max: RSS_COUNT * 3 },
          ],
          allowEmptyResult: true,
          crossPartition: {
            rss_feed_items: 'Production RSS search orders published dates across item ID ranges.',
          },
        })
        await runAndCapture(
          id,
          () => searchRssFeedItems({ has_hacker_news_references: true, limit: 25 }),
          undefined,
          undefined,
          captureOptions,
        )
        for (const timeRange of ['1m', '1y', 'all'] as const) {
          const feedId = `hacker-news-rss-feed-new-${timeRange}-${density}`
          registerScenarioContract(feedId, {
            seededRows: { posts: POST_SEED_BOUND, rss_feed_items: RSS_SEED_BOUND },
            expectations: [
              { kind: 'queryBinds', token: 'rss_feed_items.has_hacker_news_references' },
              { kind: 'maxProcessedRows', relation: 'rss_feed_items', max: RSS_SEED_BOUND * 4 },
            ],
            allowEmptyResult: true,
            crossPartition: {
              rss_feed_items: 'Personalized RSS windows rank eligible followed-source deliveries.',
            },
          })
          await runAndCapture(
            feedId,
            () =>
              getRssFeedItemFeedIds(user, {
                feed_type: 'follow_rss_feeds',
                has_hacker_news_references: true,
                time_range: timeRange,
                limit: 25,
              }),
            undefined,
            undefined,
            captureOptions,
          )
        }
      }
      await runHackerNewsReadmissionScenarios()
    })
  } finally {
    await write(
      '/* restoreHackerNewsFilterStats */ ANALYZE posts, rss_feed_items, url_hacker_news_totals, relation__post__related__url, urls, url_hostnames',
    )
  }
}

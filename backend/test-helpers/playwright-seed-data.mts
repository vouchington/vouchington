import { capturePlaywrightTopicKeys } from './playwright-seed-topic-cache.mts'
import { read, beginTransaction, type TransactionQuery } from '@data-stores/psql'
import type { QueryInput, QueryValues } from '@data-stores/psql/types'
import { upsertRecentlyViewed } from '../services/recently-viewed/index.mts'
import { refreshMaterializedViewForTest } from './refresh-materialized-view-for-test.mts'
import { seedPlaywrightCoreData } from './playwright-seed-core.mts'
import { seedPlaywrightPostData } from './playwright-seed-posts.mts'
import { seedPlaywrightFeedData } from './playwright-seed-feeds.mts'
import { seedPlaywrightPodcastData } from './playwright-seed-podcasts.mts'
import { seedPlaywrightConversations } from './playwright-seed-conversations.mts'
import { seedPlaywrightPublisherTypeTopics } from './playwright-seed-publisher-type-topics.mts'
import { seedPlaywrightRssFeedCategoryData } from './playwright-seed-rss-categories.mts'
let seeded = false

export function createPlaywrightSeedQuery(query: TransactionQuery): TransactionQuery {
  async function annotatedQuery<Row extends Record<string, unknown> = Record<string, unknown>>(
    input: QueryInput,
    values?: QueryValues,
  ) {
    if (typeof input !== 'string') {
      throw new TypeError('Playwright seed queries must be SQL strings')
    }
    // Annotate each caller's seed SQL without changing its placeholders or bindings.
    return query<Row>(`/* seedPlaywrightTestData */ ${input}`, values)
  }

  return Object.assign(annotatedQuery, { client: query.client }) as TransactionQuery
}

function getTestUserEmail(): string {
  return process.env.WEB_INTEGRATION_TEST_USER_EMAIL ?? 'tests@voucha.ai'
}
export async function seedPlaywrightTestData() {
  if (seeded) throw new Error('Playwright test data already seeded')
  seeded = true
  const testUserEmail = getTestUserEmail()
  try {
    {
      await using transaction = await beginTransaction()
      const query = transaction
      const seedQuery = createPlaywrightSeedQuery(query)
      await seedQuery(`SELECT pg_advisory_xact_lock(hashtext('voucha:playwright-test-data'))`)
      const invalidateTopics = await capturePlaywrightTopicKeys(seedQuery)
      await seedPlaywrightCoreData(seedQuery, testUserEmail)
      /* v8 ignore next -- exercised by Playwright global setup, not Vitest coverage */
      await seedPlaywrightPublisherTypeTopics(seedQuery)
      await seedPlaywrightPostData(seedQuery)
      await seedPlaywrightFeedData(seedQuery)
      await seedPlaywrightPodcastData(seedQuery)
      /* v8 ignore next -- exercised by Playwright global setup, not Vitest coverage */
      await seedPlaywrightConversations(seedQuery)
      /* v8 ignore next -- exercised by Playwright global setup, not Vitest coverage */
      await seedPlaywrightRssFeedCategoryData(seedQuery)

      await transaction.commit()
      await invalidateTopics()
    }
    // Seeded topic tags feed the trending-topics aside, which reads this view.
    await refreshMaterializedViewForTest('mv_trending_topics')
    // Include the backdated community fixture in the ranking snapshot.
    await refreshMaterializedViewForTest('mv_community_search_counts')
    /* v8 ignore next */
    const testUserId = '019f0000-0000-7000-8000-000000000000'
    /* v8 ignore next */
    const testSessionId = '019f0000-0000-7000-8000-000000000000'
    await upsertRecentlyViewed(
      'topic',
      '019c64e6-b100-7000-b000-000000000001',
      testSessionId,
      testUserId,
    )
    const { rows: rssItemRows } = await read(
      `/* seedPlaywrightTestData.rssItem */ SELECT id FROM rss_feed_item_guids WHERE guid = 'test-item-1' AND url_hostname_id = '019c64e6-1000-7000-b000-000000000001' LIMIT 1`,
    )
    const rssItemId = (rssItemRows[0] as { id: string } | undefined)?.id
    if (rssItemId) await upsertRecentlyViewed('rss_feed_item', rssItemId, testSessionId, testUserId)
  } catch (err) {
    seeded = false
    throw err
  }
}
if (import.meta.main) {
  await seedPlaywrightTestData()
  process.exit(0)
}

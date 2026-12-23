import { describe, expect, it, onTestFinished } from 'vitest'
import {
  createTestPost,
  createTestTopic,
  createTestUrlWithHostname,
  createTestUser,
} from '@voucha/test-helpers'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { testCacheReads } from '@data-stores/valkey/cache'
import { getHackerNewsUrlIdsByPostIds } from '@services/urls/hacker-news-post-urls'
import {
  getTopicMetricsByAnyCached,
  getTopicMetricsByAnyCachedBatch,
  getUserPublicByAnyCached,
  getUserPublicByAnyCachedBatch,
} from './get.mts'
import { refresh } from './refresh.mts'

/** The pools that ran the marked statement while every cache lookup missed. */
async function fillPools(marker: string, fill: () => Promise<unknown>) {
  testCacheReads!.setBypass(true)
  onTestFinished(() => testCacheReads!.setBypass(false))
  const { pools } = await observeTestPostgresQueryPools(`/* ${marker} */`, fill)
  return pools
}

// A write evicts these entries after its commit, so a lagging replica must never refill them.
describe('shared cache fills read the primary', () => {
  it.each([
    ['a single miss', (id: string) => getTopicMetricsByAnyCached(id)],
    ['a batch miss', (id: string) => getTopicMetricsByAnyCachedBatch([id])],
    ['the refresh job', (id: string) => refresh.topic_metrics(id)],
  ])('topic_metrics: %s', async (_filler, fill) => {
    const topic = await createTestTopic()

    expect(await fillPools('getTopicMetricsByAnyBatch', () => fill(topic.id))).toEqual(['write'])
  })

  it('post_hacker_news_urls: a batch miss', async () => {
    const user = await createTestUser()
    const urlId = await createTestUrlWithHostname()
    const post = await createTestPost({ user, url_id: urlId, post_type: 'link' })

    expect(
      await fillPools('getHackerNewsUrlIdsByPostIds', () =>
        getHackerNewsUrlIdsByPostIds([post.id]),
      ),
    ).toEqual(['write'])
  })

  it.each([
    ['a single miss', 'getPublicUserByAny', (id: string) => getUserPublicByAnyCached(id)],
    [
      'a batch miss',
      'getPublicUsersByAnyBatch',
      (id: string) => getUserPublicByAnyCachedBatch([id]),
    ],
  ])('users_public: %s', async (_filler, marker, fill) => {
    const user = await createTestUser()

    expect(await fillPools(marker, () => fill(user.id))).toEqual(['write'])
  })
})

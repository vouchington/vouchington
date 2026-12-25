import { describe, expect, it, onTestFinished } from 'vitest'
import {
  createTestPost,
  createTestTopic,
  createTestUrlWithHostname,
  createTestUser,
} from '@voucha/test-helpers'
import { insertTestList } from '@voucha/test-helpers/entities/lists'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { observePostgresReadRoutingForTest } from '@voucha/test-helpers/postgres-read-routing'
import { testCacheReads } from '@data-stores/valkey/cache'
import {
  getCommunityCacheKeys,
  getPostCacheKeys,
  getTopicCacheKeys,
  getUrlHostnameCacheKeys,
  getUserCacheKeys,
} from '@services/entity-cache/keys'
import { getCopyrightJurisdictionAvailabilityCached } from '@services/copyright-notices/jurisdiction-policy'
import { listCurrencies } from '@services/currencies'
import {
  getReferralLinkValidationCached,
  listReferralLinkValidationsCached,
} from '@services/referral-program-link-validations/cached'
import { getReferralProgramValidationInfoCached } from '@services/topics/attributes-cached'
import { getListProvenanceFacts } from '@services/content-provenance'
import { getPublicFediverseInstanceAttributesCachedBatch } from '@services/fediverse-instances/public-attributes'
import { getHackerNewsUrlIdsByPostIds } from '@services/urls/hacker-news-post-urls'
import { getCommunityListItemCountsCached } from '@services/communities/list-items/get'
import { getCommunityByAnyCachedBatch } from '@services/communities/get-cached'
import { getCachedElectionGroups } from '@services/elections-votes/shared/cached-groups'
import { getAnonymousPostSnapshotByAnyCached } from '@services/posts/anonymous-snapshot'
import { getPostsWithRootsByAnyCached } from '@services/posts/get-cached-with-roots'
import {
  getAgentModerationElectionByIdCachedBatch,
  getCanonicalRssFeedByAnyCachedBatch,
  getCanonicalUrlByAnyCachedBatch,
  getEntityRelationElectionByTargetCachedBatch,
  getHostnameElectionByIdCached,
  getHostnameElectionByIdCachedBatch,
  getPostElectionByIdCached,
  getRssFeedItemElectionByIdCachedBatch,
  getTopicElectionByIdCachedBatch,
  getPostByAnyCached,
  getPostByAnyCachedBatch,
  getPostElectionByIdCachedBatch,
  getPostMetricsByAnyCachedBatch,
  getRssFeedItemByIdCachedBatch,
  getTopicByAnyCached,
  getTopicByAnyCachedBatch,
  getTopicByAnyWithRedirectCachedBatch,
  getTopicMetricsByAnyCached,
  getTopicMetricsByAnyCachedBatch,
  getUserPublicByAnyCached,
  getUserPublicByAnyCachedBatch,
} from './get.mts'
import { getUserMetricsByAnyCached, refreshUserMetricsCache } from './metrics.mts'
import { getRssFeedByIdCachedBatch } from './rss-feeds.mts'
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

  it.each([
    ['a single miss', (id: string) => getUserMetricsByAnyCached(id)],
    ['the refresh job', (id: string) => refreshUserMetricsCache(id)],
  ])('user_metrics: %s', async (_filler, fill) => {
    const user = await createTestUser()

    expect(await fillPools('getUserMetricsRowByAny', () => fill(user.id))).toEqual(['write'])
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

  it.each([
    [
      'topic_attributes',
      'getTopicAttributes',
      async () => getReferralProgramValidationInfoCached((await createTestTopic()).id),
    ],
    [
      'referral_link_validations',
      'getReferralLinkValidationEntry',
      () => getReferralLinkValidationCached(crypto.randomUUID()),
    ],
    [
      'referral_link_validation_list',
      'listReferralLinkValidations',
      () => listReferralLinkValidationsCached(),
    ],
    ['currencies', 'listCurrencies', () => listCurrencies()],
    [
      'copyright_jurisdiction_availability',
      'getCopyrightJurisdictionAvailability',
      () => getCopyrightJurisdictionAvailabilityCached(),
    ],
  ])('%s: a miss', async (_entry, marker, fill) => {
    expect(await fillPools(marker, fill)).toEqual(['write'])
  })

  it.each([
    ['a single miss', (ids: string[]) => getPublicFediverseInstanceAttributesCachedBatch(ids)],
    [
      'a batch miss',
      (ids: string[]) =>
        getPublicFediverseInstanceAttributesCachedBatch([...ids, crypto.randomUUID()]),
    ],
  ])('fediverse_instances: %s', async (_filler, fill) => {
    const topic = await createTestTopic()

    expect(
      await fillPools('getFediverseInstanceAttributesByIdBatch', () => fill([topic.id])),
    ).toEqual(['write'])
  })

  it('list_provenance: a miss', async () => {
    const user = await createTestUser()
    const list = await insertTestList({ ownerUserId: user.id, name: 'Filled list' })

    expect(
      await fillPools('getListProvenanceFacts', () => getListProvenanceFacts([list.id])),
    ).toEqual(['write'])
  })

  it.each([
    ['posts: a single miss', 'getPostByAny', (id: string) => getPostByAnyCached(id)],
    ['posts: a batch miss', 'getPostsByAnyBatch', (id: string) => getPostByAnyCachedBatch([id])],
    [
      'posts: a miss with roots',
      'getPostsWithRootsByAnyBatch',
      (id: string) => getPostsWithRootsByAnyCached([id]),
    ],
    [
      'post_metrics: a batch miss',
      'getPostMetricsByAnyBatch',
      (id: string) => getPostMetricsByAnyCachedBatch([id]),
    ],
    [
      'post_metrics: the refresh job',
      'getPostMetricsByAnyBatch',
      (id: string) => refresh.post_metrics(id),
    ],
    [
      'post_elections: a grouped miss',
      'getCachedElectionGroups',
      (id: string) => getCachedElectionGroups({ post: [id] }),
    ],
  ])('%s', async (_entry, marker, fill) => {
    const post = await createTestPost({ user: await createTestUser() })

    expect(await fillPools(marker, () => fill(post.id))).toEqual(['write'])
  })

  it.each([
    ['topics: a single miss', 'getTopicByAny', (id: string) => getTopicByAnyCached(id)],
    ['topics: a batch miss', 'getTopicsByAnyBatch', (id: string) => getTopicByAnyCachedBatch([id])],
    [
      'topics_with_redirect: a batch miss',
      'getTopicsByAnyWithRedirectBatch',
      (id: string) => getTopicByAnyWithRedirectCachedBatch([id]),
    ],
  ])('%s', async (_entry, marker, fill) => {
    const topic = await createTestTopic()

    expect(await fillPools(marker, () => fill(topic.id))).toEqual(['write'])
  })

  it.each([
    ['a miss', (id: string): Promise<unknown> => getUserMetricsByAnyCached(id)],
    ['the refresh job', (id: string): Promise<unknown> => refreshUserMetricsCache(id)],
  ])('user_metrics: %s uses only the primary for every nested count', async (_filler, fill) => {
    const user = await createTestUser()
    testCacheReads!.setBypass(true)
    onTestFinished(() => testCacheReads!.setBypass(false))
    const routing = await observePostgresReadRoutingForTest()
    onTestFinished(() => routing.close())

    await routing.run(() => fill(user.id))

    expect(routing.primaryAcquisitions()).toBeGreaterThan(0)
    expect(routing.replicaAcquisitions()).toBe(0)
  })

  // An id that names nothing still runs each query, so no fixture is needed.
  it.each<[string, (id: string) => Promise<unknown>]>([
    ['topic_elections', id => getTopicElectionByIdCachedBatch([id])],
    ['hostname_elections: single', id => getHostnameElectionByIdCached(id)],
    ['hostname_elections: batch', id => getHostnameElectionByIdCachedBatch([id])],
    ['post_elections: single', id => getPostElectionByIdCached(id)],
    ['rss_feed_item_elections', id => getRssFeedItemElectionByIdCachedBatch([id])],
    ['agent_moderation_elections', id => getAgentModerationElectionByIdCachedBatch([id])],
    [
      'entity_relation_elections',
      id =>
        getEntityRelationElectionByTargetCachedBatch([
          { entityRelationId: id, relationTable: 'relation__post__category__topic' },
        ]),
    ],
    ['canonical_urls', id => getCanonicalUrlByAnyCachedBatch([id])],
    ['canonical_rss_feeds', id => getCanonicalRssFeedByAnyCachedBatch([id])],
    ['community_list_item_counts', id => getCommunityListItemCountsCached(id)],
  ])('%s: a miss for an absent id never touches the replica', async (_entry, fill) => {
    testCacheReads!.setBypass(true)
    onTestFinished(() => testCacheReads!.setBypass(false))
    const routing = await observePostgresReadRoutingForTest()
    onTestFinished(() => routing.close())

    await routing.run(() => fill(crypto.randomUUID()))

    expect(routing.primaryAcquisitions()).toBeGreaterThan(0)
    expect(routing.replicaAcquisitions()).toBe(0)
  })

  // These loaders run their query for an id that names nothing, so no fixture is needed.
  it.each([
    ['communities', 'getCommunitiesByAnyIds', (id: string) => getCommunityByAnyCachedBatch([id])],
    ['rss_feeds', 'getRssFeedsByIdBatch', (id: string) => getRssFeedByIdCachedBatch([id])],
    [
      'rss_feed_items',
      'getRssFeedItemsByIdBatch',
      (id: string) => getRssFeedItemByIdCachedBatch([id]),
    ],
  ])('%s: a miss', async (_entry, marker, fill) => {
    expect(await fillPools(marker, () => fill(crypto.randomUUID()))).toEqual(['write'])
  })

  it.each([
    [
      'anonymous_post_snapshots',
      (id: string): Promise<unknown> => getAnonymousPostSnapshotByAnyCached(id),
    ],
    ['post_elections', (id: string): Promise<unknown> => getPostElectionByIdCachedBatch([id])],
  ])('%s: a miss never touches the replica', async (_entry, fill) => {
    const post = await createTestPost({ user: await createTestUser() })
    testCacheReads!.setBypass(true)
    onTestFinished(() => testCacheReads!.setBypass(false))
    const routing = await observePostgresReadRoutingForTest()
    onTestFinished(() => routing.close())

    await routing.run(() => fill(post.id))

    expect(routing.primaryAcquisitions()).toBeGreaterThan(0)
    expect(routing.replicaAcquisitions()).toBe(0)
  })
})

// Eviction follows the commit, so a key a lagging replica does not know yet would never be evicted.
describe('cache keys to evict resolve on the primary', () => {
  it.each([
    ['getUserCacheKeys', getUserCacheKeys],
    ['getTopicCacheKeys', getTopicCacheKeys],
    ['getCommunityCacheKeys', getCommunityCacheKeys],
    ['getPostCacheKeys', getPostCacheKeys],
    ['getUrlHostnameCacheKeys', getUrlHostnameCacheKeys],
  ])('%s', async (marker, resolveKeys) => {
    const id = crypto.randomUUID()

    const { result, pools } = await observeTestPostgresQueryPools(`/* ${marker} */`, () =>
      resolveKeys(id),
    )

    expect(result).toEqual([id])
    expect(pools).toEqual(['write'])
  })
})

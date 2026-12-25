import { describe, expect, it, onTestFinished } from 'vitest'
import {
  createTestPost,
  createTestTopic,
  createTestUrlWithHostname,
  createTestUser,
} from '@voucha/test-helpers'
import { insertTestList } from '@voucha/test-helpers/entities/lists'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { testCacheReads } from '@data-stores/valkey/cache'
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
import {
  getTopicMetricsByAnyCached,
  getTopicMetricsByAnyCachedBatch,
  getUserPublicByAnyCached,
  getUserPublicByAnyCachedBatch,
} from './get.mts'
import { getUserMetricsByAnyCached, refreshUserMetricsCache } from './metrics.mts'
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
})

import { caches } from '../../services/entity-cache/caches.mts'
import { clearTopicMarkers, clearEntryMarkers, createTestUser } from './statement-actor.mts'
import { v7 } from 'uuid'
import { addAdditionalHostname } from '../../services/topics/additional-hostnames.mts'
import { insertTestTopicClaim } from '../entities/topic-claims.mts'
import {
  insertEntityRelation,
  setTestEntityRelationIdAndScore,
} from '../entities/entity-relations.mts'
import { createOfficialReferralLink } from '../../services/official-referral-program-links/index.mts'
import { prioritizedLinksCache } from '../../services/user-referral-program-links/prioritized-links-cache.mts'
import { createCuratedItem } from '../../services/curated-aside-items/index.mts'
import {
  createTrendingTopicData,
  createTrendingTopicCursorBefore,
} from '../entities/trending-topics.mts'
import { refreshMaterializedViewForTest } from '../refresh-materialized-view-for-test.mts'
import {
  insertTopicElectionVote,
  upsertHostnameVote,
  createRandomString,
  WEB_PROVENANCE,
  createReferralProgramFixture,
  insertTestTopic,
  insertTestUrlHostname,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { insertTestCard } from '@voucha/test-helpers/entities/cards'
import { insertTestRetailer, getTestCountryId } from '@voucha/test-helpers/entities/retailers'
import { insertTestSpendingCategory } from '@voucha/test-helpers/entities/spending-categories'

export async function topicPaths(userId?: string) {
  // The global ranking changes as other suites publish fixtures. Start immediately
  // before our own score and ID so the cold and warm requests hydrate the same topic.
  const { topicId } = await createTrendingTopicData({
    postTagCount: 1,
    rssItemTagCount: 1,
    netVote: 1,
  })
  await refreshMaterializedViewForTest('mv_trending_topics')
  await clearTopicMarkers(topicId)
  const after = encodeURIComponent(createTrendingTopicCursorBefore(topicId, 6))
  const admin = await createTestUser({ administrator: true })
  const createdById = admin.id
  const suffix = createRandomString(10).toLowerCase()
  const hostname = await insertTestUrlHostname({ hostname: `budget-${suffix}.example.com` })
  const retailerSlug = `retailer-${suffix}`
  const referralSlug = `referral-${suffix}`
  const retailer = await insertTestTopic({ name: retailerSlug, slug: retailerSlug, createdById })
  await insertTestRetailer({ topicId: retailer })
  const category = await insertTestTopic({
    name: `Category ${suffix}`,
    slug: `category-${suffix}`,
    createdById,
  })
  const table = 'relation__topic__category__topic'
  await insertEntityRelation(table, retailer, category)
  const categoryRelationId = v7()
  await setTestEntityRelationIdAndScore(table, retailer, category, categoryRelationId, 1)
  const claimed = await insertTestTopic({
    name: `Claim ${suffix}`,
    slug: `claim-${suffix}`,
    hostnameId: hostname,
    createdById,
  })
  if (userId) {
    await insertTopicElectionVote(userId, retailer, 1)
    await upsertHostnameVote(hostname, userId, 1)
    await insertTestTopicClaim({ topicId: claimed, claimantUserId: userId })
  }
  const [{ referralProgramId, validationId }, card, spending, rewards, status] = await Promise.all([
    createReferralProgramFixture({ createdById, slug: referralSlug }),
    insertTestCard({ createdById }),
    insertTestSpendingCategory({ createdById }),
    // Rewards reads require both a typed topic and its extension row.
    insertTestTopic({
      createdById,
      name: `Rewards ${suffix}`,
      slug: `rewards-${suffix}`,
      topicType: 'rewards_program',
    }),
    insertTestTopic({
      createdById,
      name: `Status ${suffix}`,
      slug: `status-${suffix}`,
      topicType: 'rewards_program_status',
    }),
  ])
  const setup = createRequest()
  await setup.authenticateAs(admin)
  const alias = `alias-${suffix}`
  if (userId) {
    await setup.post(`/api/v1/topics/${claimed}/aliases`).send({ aliases: alias }).expect(201)
    await addAdditionalHostname(claimed, `extra-${suffix}.example.com`, createdById)
  }
  await createCuratedItem(admin, 'topic', retailer, 0)
  await setup
    .put(`/api/v1/topics/${retailer}/retailer/countries`)
    .send({ country_ids: [await getTestCountryId('US')] })
    .expect(200)
  await setup
    .post(`/api/v1/referral-link-validations/${validationId}/rules`)
    .send({
      hostname: `bank-${suffix}.com`,
      pathname: '/ref/%',
      is_referral_link_url: true,
      example_urls: [`https://bank-${suffix}.com/ref/you`],
    })
    .expect(201)
  await createOfficialReferralLink(admin, WEB_PROVENANCE, {
    referral_program_id: referralProgramId,
    url: `https://bank-${suffix}.com/ref/official`,
  })
  const topics = '/api/v1/topics'
  await setup
    .patch(`${topics}/${rewards}/rewards-program`)
    .send({ company_topic_id: null })
    .expect(200)
  await setup.patch(`${topics}/${status}`).send({ rewards_program_id: rewards }).expect(200)
  await setup
    .patch(`${topics}/${status}/rewards-program-status`)
    .send({ order_index: 1 })
    .expect(200)
  // The writes above evict these entries, which would measure the next fill as a miss.
  const written = [retailer, rewards, status, referralProgramId]
  await Promise.all([
    clearEntryMarkers(caches.topics, [...written, `status-${suffix}`, `rewards-${suffix}`]),
    clearEntryMarkers(caches.topic_attributes, written),
    clearEntryMarkers(caches.referral_link_validations, [validationId]),
    clearEntryMarkers(prioritizedLinksCache, [referralProgramId]),
  ])

  return {
    categoryRelationId,
    paths: {
      '/api/v1/topics/aliases': `/api/v1/topics/aliases?q=${alias}`,
      '/api/v1/hostnames/:id/votes': `/api/v1/hostnames/${hostname}/votes`,
      '/api/v1/topics/:id/votes': `${topics}/${retailer}/votes`,
      '/api/v1/topics/:idOrSlug/additional-hostnames': `${topics}/${claimed}/additional-hostnames`,
      '/api/v1/topics/:idOrSlug/aliases': `${topics}/${claimed}/aliases`,
      '/api/v1/topics/:idOrSlug/claims': `${topics}/${claimed}/claims`,
      '/api/v1/topics/:idOrSlug/follow-context': `${topics}/${retailer}/follow-context`,
      '/api/v1/topics/:referralProgramId/referral-program/validations': `${topics}/${referralProgramId}/referral-program/validations`,
      '/api/v1/topics/:referralProgramId/referral-program/validations/:validationIdOrSlug': `${topics}/${referralProgramId}/referral-program/validations/${validationId}`,
      '/api/v1/referral-programs/:id/official-referral-links': `/api/v1/referral-programs/${referralProgramId}/official-referral-links`,
      '/api/v1/trending-topics': `/api/v1/trending-topics?limit=1&min_score=6&after=${after}`,
      '/api/v1/hostnames': `/api/v1/hostnames?hostname=budget-${suffix}.example.com`,
      '/api/v1/hostnames/:id': `/api/v1/hostnames/${hostname}`,
      '/api/v1/hostnames/compare': `/api/v1/hostnames/compare?ids=${hostname}`,
      '/api/v1/referral-link-validations': '/api/v1/referral-link-validations',
      '/api/v1/referral-link-validations/:idOrSlug': `/api/v1/referral-link-validations/${validationId}`,
      '/api/v1/referral-link-validations/:validationId/rules': `/api/v1/referral-link-validations/${validationId}/rules`,
      '/api/v1/topics': `${topics}?q=${retailerSlug}`,
      '/api/v1/topics/publisher-types': `${topics}/publisher-types`,
      '/api/v1/topics/compare': `${topics}/compare?slugs=${retailerSlug},${referralSlug}`,
      '/api/v1/topics/:id/prioritized-referral-links': `${topics}/${referralProgramId}/prioritized-referral-links`,
      '/api/v1/topics/:idOrSlug': `${topics}/${retailer}`,
      '/api/v1/topics/:idOrSlug/card': `${topics}/${card}/card`,
      '/api/v1/topics/:idOrSlug/experience-summary': `${topics}/${retailer}/experience-summary`,
      '/api/v1/topics/:idOrSlug/referral-program/validation-info': `${topics}/${referralProgramId}/referral-program/validation-info`,
      '/api/v1/topics/:idOrSlug/relation-previews': `${topics}/${retailer}/relation-previews`,
      '/api/v1/topics/:idOrSlug/retailer': `${topics}/${retailer}/retailer`,
      '/api/v1/topics/:idOrSlug/retailer/countries': `${topics}/${retailer}/retailer/countries`,
      '/api/v1/topics/:idOrSlug/rewards-program': `${topics}/${rewards}/rewards-program`,
      '/api/v1/topics/:idOrSlug/rewards-program-status': `${topics}/${status}/rewards-program-status`,
      '/api/v1/topics/:idOrSlug/spending-category': `${topics}/${spending}/spending-category`,
    },
  }
}

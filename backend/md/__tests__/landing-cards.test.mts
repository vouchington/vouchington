import * as anonymousCacheGeneration from '@services/entity-cache/anonymous-cache-generation'
import {
  createTestUser,
  insertScoredPostTopicCategoryRelation,
  insertTestCommunity,
  insertTestReview,
  insertTestTopic,
  setMarkdownPostVotesForTest,
} from '@voucha/test-helpers'
import { insertTestUserReferralProgramLink } from '@voucha/test-helpers/entities/referral-links'
import { createReferralProgramFixture } from '@voucha/test-helpers/entities/referral-programs'
import { createTestUrlWithHostname } from '@voucha/test-helpers/entities/urls'
import { refreshMaterializedViewForTest } from '@voucha/test-helpers/refresh-materialized-view-for-test'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { listLandingCardLinks } from '../landing-cards.mts'

describe('tagged reviews on a topic page', () => {
  it('links the voted reviews with the tag and no others', async () => {
    const user = await createTestUser()
    const tag = `cards-${crypto.randomUUID()}`
    const [topicId, otherTopicId] = await Promise.all(
      [tag, `other-${tag}`].map(slug =>
        insertTestTopic({ name: slug, slug, createdById: user.id }),
      ),
    )
    const seed = async (title: string, topic: string, votes: number) => {
      const postId = await insertTestReview({
        userId: user.id,
        title: `${title} ${tag}`,
        topicRatings: [{ topicId: topic, rating: 4 }],
      })
      await insertScoredPostTopicCategoryRelation(postId, topic, user.id)
      if (votes > 0) await setMarkdownPostVotesForTest({ postId, countUp: votes })
      return postId
    }
    const listed = await seed('listed', topicId!, 1)
    // As many newer reviews as the page shows must not push the voted one out.
    for (const name of ['unvoted-1', 'unvoted-2', 'unvoted-3']) await seed(name, topicId!, 0)
    await seed('elsewhere', otherTopicId!, 1)

    expect(await listLandingCardLinks({ kind: 'reviews', tag }, key => key)).toEqual([
      `- [listed ${tag}](https://voucha.ai/review/${listed})`,
    ])
  })

  it('links the three newest voted reviews', async () => {
    const user = await createTestUser()
    const tag = `cards-${crypto.randomUUID()}`
    const topicId = await insertTestTopic({ name: tag, slug: tag, createdById: user.id })
    for (const title of ['first', 'second', 'third', 'fourth']) {
      const postId = await insertTestReview({
        userId: user.id,
        title,
        topicRatings: [{ topicId, rating: 4 }],
      })
      await insertScoredPostTopicCategoryRelation(postId, topicId, user.id)
      await setMarkdownPostVotesForTest({ postId, countUp: 1 })
    }

    expect(await listLandingCardLinks({ kind: 'reviews', tag }, key => key)).toEqual([
      expect.stringContaining('[fourth]'),
      expect.stringContaining('[third]'),
      expect.stringContaining('[second]'),
    ])
  })

  it('gives a review without a title a visible link', async () => {
    const user = await createTestUser()
    const tag = `cards-${crypto.randomUUID()}`
    const topicId = await insertTestTopic({ name: tag, slug: tag, createdById: user.id })
    const postId = await insertTestReview({
      userId: user.id,
      title: '',
      markdown: 'A review with a body and no title.',
      topicRatings: [{ topicId, rating: 4 }],
    })
    await insertScoredPostTopicCategoryRelation(postId, topicId, user.id)
    await setMarkdownPostVotesForTest({ postId, countUp: 1 })

    expect(await listLandingCardLinks({ kind: 'reviews', tag }, key => key)).toEqual([
      `- [shared.untitledPost.review](https://voucha.ai/review/${postId})`,
    ])
  })

  it('lists nothing for a tag that nothing uses', async () => {
    expect(
      await listLandingCardLinks(
        { kind: 'reviews', tag: `missing-${crypto.randomUUID()}` },
        key => key,
      ),
    ).toEqual([])
  })
})

// These rankings cover every row in the shared database, so the tests check what each list links to
// and how long it is, not which rows win. `native-mv-contracts` covers the trending feeds.
describe('ranked cards on a topic page', () => {
  beforeEach(() => {
    vi.spyOn(anonymousCacheGeneration, 'getAnonymousCacheGeneration').mockResolvedValue(
      crypto.randomUUID(),
    )
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('links at most three communities', async () => {
    const user = await createTestUser()
    const suffix = crypto.randomUUID()
    await insertTestCommunity({
      name: `Cards ${suffix}`,
      slug: `cards-${suffix}`,
      createdById: user.id,
    })

    const links = await listLandingCardLinks({ kind: 'communities' }, key => key)
    expect(links.length).toBeGreaterThan(0)
    expect(links.length).toBeLessThanOrEqual(3)
    for (const link of links) {
      expect(link).toMatch(/^- \[.+\]\(https:\/\/voucha\.ai\/communities\/[^/)]+\)$/)
    }
  })

  it('links at most three referral programs, each to its referral links', async () => {
    const user = await createTestUser()
    const [{ referralProgramId }, urlId] = await Promise.all([
      createReferralProgramFixture({ createdById: user.id }),
      createTestUrlWithHostname(),
    ])
    // Only programs with an active link are ranked.
    await insertTestUserReferralProgramLink({ userId: user.id, referralProgramId, urlId })
    await refreshMaterializedViewForTest('mv_referral_program_link_counts')

    const links = await listLandingCardLinks({ kind: 'referral_programs' }, key => key)
    expect(links.length).toBeGreaterThan(0)
    expect(links.length).toBeLessThanOrEqual(3)
    for (const link of links) {
      expect(link).toMatch(/\]\(https:\/\/voucha\.ai\/[^/]+\/[^/]+\/referral-links\)$/)
    }
  })
})

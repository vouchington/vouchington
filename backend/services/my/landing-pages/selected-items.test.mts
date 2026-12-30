import { observePostgresReadRoutingForTest } from '@voucha/test-helpers/postgres-read-routing'
import { deleteTestPostReviewRating } from '@voucha/test-helpers/entities/post-review-ratings'
import { deleteProfileLink } from '../profile-links.mts'
import { describe, expect, it, onTestFinished } from 'vitest'
import {
  createTestUser,
  createTestReferralProgramLink,
  enableReferralProgramByTopicId,
} from '@voucha/test-helpers'
import { createTestLandingPageProfileLinkItem } from '@voucha/test-helpers/entities/landing-pages'
import { insertTestReview, insertTestTopic } from '@voucha/test-helpers/entities/topics'
import { setTestPostClearanceStatus } from '@voucha/test-helpers/entities/post-clearance'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { paginationConfig } from '@services/pagination'
import { deactivateUserReferralLink } from '../../user-referral-program-links/activate.mts'
import { createMyLandingPage } from './create.mts'
import { replaceMyLandingPageItems } from './replace-items.mts'
import { getMyLandingPage } from './get.mts'
import { getMyLandingPageCandidates } from './candidates.mts'
import { landingPageLimitsConfig } from './limits.mts'
import { LANDING_PAGE_ITEM_LIMIT_REACHED } from '@modules/on-error/error-codes'

describe('landing page submitted selections', () => {
  it('checks newly added profile links on the primary when an empty editor saves', async () => {
    const user = await createTestUser()
    const page = await createMyLandingPage(user.id, { title: 'New', slug: 'new' })
    const { landingPageItemId } = await createTestLandingPageProfileLinkItem(user.id, page.id)
    const routing = await observePostgresReadRoutingForTest()
    onTestFinished(() => routing.close())
    await expect(
      routing.run(() => replaceMyLandingPageItems(user.id, page.id, [], [], page)),
    ).rejects.toMatchObject({ status: 409, code: 'LANDING_PAGE_ITEMS_CHANGED' })
    expect(routing.replicaAcquisitions()).toBe(0)
    expect((await getMyLandingPage(user.id, page.id)).items).toMatchObject([
      { id: landingPageItemId },
    ])
  })

  it('reports a conflict when the stale draft still names a cascaded profile link', async () => {
    const user = await createTestUser()
    const page = await createMyLandingPage(user.id, { title: 'Lost', slug: 'lost' })
    const { profileLinkId, landingPageItemId } = await createTestLandingPageProfileLinkItem(
      user.id,
      page.id,
    )
    await deleteProfileLink(user.id, profileLinkId)
    await expect(
      replaceMyLandingPageItems(
        user.id,
        page.id,
        [landingPageItemId],
        [{ type: 'profile_link', profile_link_id: profileLinkId }],
      ),
    ).rejects.toMatchObject({ status: 409, code: 'LANDING_PAGE_ITEMS_CHANGED' })
  })

  it('keeps equal IDs from different candidate types in their own arrays', async () => {
    const user = await createTestUser()
    const reviewId = await insertTestReview({ userId: user.id, topicRatings: [] })
    const page = await createMyLandingPage(user.id, { title: 'Equal IDs', slug: 'equal-ids' })
    await createTestLandingPageProfileLinkItem(user.id, page.id, reviewId)
    const { candidates, page_info } = await getMyLandingPageCandidates(user.id)
    expect(candidates.profile_links.map(link => link.id)).toEqual([reviewId])
    expect(candidates.reviews.map(review => review.id)).toEqual([reviewId])
    expect(candidates.referral_links).toEqual([])
    expect(page_info.has_next_page).toBe(false)
    const first = await getMyLandingPageCandidates(user.id, { limit: 1 })
    expect(first.candidates.profile_links.map(link => link.id)).toEqual([reviewId])
    expect(first.candidates.reviews).toEqual([])
    expect(first.page_info.has_next_page).toBe(true)
    const next = await getMyLandingPageCandidates(user.id, {
      limit: 1,
      after: first.page_info.end_cursor,
    })
    expect(next.candidates.profile_links).toEqual([])
    expect(next.candidates.reviews.map(review => review.id)).toEqual([reviewId])
    expect(next.page_info.has_next_page).toBe(false)
  })

  it('accepts an older selected review beyond the candidate page and hydrates it for editing', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(paginationConfig, { default_limit: 1 }))
    const user = await createTestUser()
    const older = await insertTestReview({ userId: user.id, topicRatings: [] })
    const newer = await insertTestReview({ userId: user.id, topicRatings: [] })
    const candidates = await getMyLandingPageCandidates(user.id)
    expect(candidates.candidates.reviews.map(review => review.id)).toEqual([newer])
    expect(candidates.page_info.has_next_page).toBe(true)
    const page = await createMyLandingPage(user.id, {
      title: 'Old selection',
      slug: 'old-selection',
    })
    const saved = await replaceMyLandingPageItems(
      user.id,
      page.id,
      [],
      [{ type: 'review', review_post_id: older }],
    )
    expect(saved.items).toEqual([
      expect.objectContaining({ type: 'review', review: expect.objectContaining({ id: older }) }),
    ])
    expect((await getMyLandingPage(user.id, page.id)).items).toEqual(saved.items)
  })

  it('reports a grouped review that lost its rating while the editor was open', async () => {
    const user = await createTestUser()
    const topicId = await insertTestTopic({
      name: `Group ${crypto.randomUUID()}`,
      slug: `group-${crypto.randomUUID()}`,
      createdById: user.id,
    })
    const reviewId = await insertTestReview({
      userId: user.id,
      topicRatings: [{ topicId, rating: 4 }],
    })
    // The second review keeps the topic available after the first loses its rating.
    const retainedId = await insertTestReview({
      userId: user.id,
      topicRatings: [{ topicId, rating: 3 }],
    })
    const page = await createMyLandingPage(user.id, { title: 'Group', slug: 'group' })
    const group = {
      type: 'topic_group' as const,
      topic_id: topicId,
      entries: [reviewId, retainedId].map(review_post_id => ({
        type: 'review' as const,
        review_post_id,
      })),
    }
    const saved = await replaceMyLandingPageItems(user.id, page.id, [], [group])
    await deleteTestPostReviewRating(reviewId, topicId)
    await expect(
      replaceMyLandingPageItems(
        user.id,
        page.id,
        saved.items.map(item => item.id),
        [group],
      ),
    ).rejects.toMatchObject({ status: 400, code: 'LANDING_PAGE_REVIEW_TOPIC_MISMATCH' })
  })

  it('counts topic groups and their nested entries and preserves strict eligibility and membership checks', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(landingPageLimitsConfig, { items_per_page: 2 }),
    )
    const user = await createTestUser()
    const other = await createTestUser()
    const topicId = await insertTestTopic({
      name: `Selected ${crypto.randomUUID()}`,
      slug: `selected-${crypto.randomUUID()}`,
      createdById: user.id,
      topicType: 'referral_program',
    })
    await enableReferralProgramByTopicId(topicId)
    const review = await insertTestReview({
      userId: user.id,
      topicRatings: [{ topicId, rating: 5 }],
    })
    const unrelated = await insertTestReview({ userId: user.id, topicRatings: [] })
    const foreign = await insertTestReview({
      userId: other.id,
      topicRatings: [{ topicId, rating: 4 }],
    })
    const referral = await createTestReferralProgramLink({
      userId: user.id,
      referralProgramId: topicId,
      label: 'Selected',
      url: 'https://example.com/selected',
    })
    const page = await createMyLandingPage(user.id, { title: 'Selected', slug: 'selected' })
    const saved = await replaceMyLandingPageItems(
      user.id,
      page.id,
      [],
      [
        {
          type: 'topic_group',
          topic_id: topicId,
          entries: [{ type: 'review', review_post_id: review }],
        },
      ],
    )
    await expect(
      replaceMyLandingPageItems(
        user.id,
        page.id,
        saved.items.map(item => item.id),
        [
          {
            type: 'topic_group',
            topic_id: topicId,
            entries: [
              { type: 'review', review_post_id: review },
              { type: 'referral_link', referral_link_id: referral },
            ],
          },
        ],
      ),
    ).rejects.toMatchObject({ status: 409, code: LANDING_PAGE_ITEM_LIMIT_REACHED })
    await expect(
      replaceMyLandingPageItems(
        user.id,
        page.id,
        saved.items.map(item => item.id),
        [{ type: 'review', review_post_id: foreign }],
      ),
    ).rejects.toMatchObject({ status: 400 })
    await expect(
      replaceMyLandingPageItems(
        user.id,
        page.id,
        saved.items.map(item => item.id),
        [
          {
            type: 'topic_group',
            topic_id: topicId,
            entries: [{ type: 'review', review_post_id: unrelated }],
          },
        ],
      ),
    ).rejects.toMatchObject({ status: 400 })
    await setTestPostClearanceStatus(unrelated, 'pending', user.id)
    await expect(
      replaceMyLandingPageItems(
        user.id,
        page.id,
        saved.items.map(item => item.id),
        [{ type: 'review', review_post_id: unrelated }],
      ),
    ).rejects.toMatchObject({ status: 400 })
    await deactivateUserReferralLink(user, referral)
    await expect(
      replaceMyLandingPageItems(
        user.id,
        page.id,
        saved.items.map(item => item.id),
        [{ type: 'referral_link', referral_link_id: referral }],
      ),
    ).rejects.toMatchObject({ status: 400 })
    expect((await getMyLandingPage(user.id, page.id)).items).toEqual([
      expect.objectContaining({
        type: 'topic_group',
        entries: [
          expect.objectContaining({
            type: 'review',
            review: expect.objectContaining({ id: review }),
          }),
        ],
      }),
    ])
    await setTestPostClearanceStatus(review, 'pending', user.id)
    await expect(
      replaceMyLandingPageItems(
        user.id,
        page.id,
        saved.items.map(item => item.id),
        [
          {
            type: 'topic_group',
            topic_id: topicId,
            entries: [{ type: 'review', review_post_id: review }],
          },
        ],
      ),
    ).rejects.toMatchObject({ status: 400, code: 'LANDING_PAGE_SELECTION_UNAVAILABLE' })
  })
})

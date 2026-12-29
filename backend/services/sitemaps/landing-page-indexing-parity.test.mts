import {
  createTestLandingPage,
  createTestLandingPageGroupedReferralItem,
  createTestLandingPageGroupedReviewItem,
  createTestLandingPageLinkItem,
  createTestLandingPageProfileLinkItem,
  createTestLandingPageReviewItem,
  createTestPost,
  createTestReferralProgramLink,
  createTestTopic,
  createTestUser,
  insertTestReferralProgram,
  insertTestUrlHostname,
  mergeTopicForTest,
  setTestPostClearanceStatus,
  softDeleteTopic,
} from '@voucha/test-helpers'
import { getPublicLandingPage } from '@services/my/landing-pages/public'
import { replaceMyLandingPageItems } from '@services/my/landing-pages/replace-items'
import { createProfileLink } from '@services/my/profile-links'
import { describe, expect, it } from 'vitest'
import { readSitemapFamilyPage } from './family-queries.mts'

type TestUser = Awaited<ReturnType<typeof createTestUser>>
type AddItems = (user: TestUser, landingPageId: string) => Promise<unknown>

async function addProfileLink(
  user: TestUser,
  landingPageId: string,
  link: Parameters<typeof createProfileLink>[1],
) {
  const { id } = await createProfileLink(user.id, link)
  await replaceMyLandingPageItems(
    user.id,
    landingPageId,
    [],
    [{ type: 'profile_link', profile_link_id: id }],
  )
}

async function createReferralLink(user: TestUser) {
  const programId = await insertTestReferralProgram({ createdById: user.id })
  const linkId = await createTestReferralProgramLink({
    userId: user.id,
    referralProgramId: programId,
    url: `https://example.com/referral-${crypto.randomUUID()}`,
    label: 'Referral',
  })
  return { programId, linkId }
}

async function addReferralLink(user: TestUser, landingPageId: string) {
  const { programId, linkId } = await createReferralLink(user)
  await replaceMyLandingPageItems(
    user.id,
    landingPageId,
    [],
    [{ type: 'referral_link', referral_link_id: linkId }],
  )
  return programId
}

/** The group's own topic stays live, so only the link's program decides the outcome. */
async function addGroupedReferralLink(user: TestUser, landingPageId: string) {
  const { programId, linkId } = await createReferralLink(user)
  const topic = await createTestTopic({ user })
  await createTestLandingPageGroupedReferralItem(landingPageId, topic.id, linkId)
  return programId
}

async function mergeProgram(user: TestUser, programId: string) {
  const destinationId = await insertTestReferralProgram({ createdById: user.id })
  await mergeTopicForTest(programId, destinationId, user.id)
}

async function addReview(user: TestUser, landingPageId: string) {
  const review = await createTestPost({ user, post_type: 'review' })
  await createTestLandingPageReviewItem(landingPageId, review.id)
  return review.id
}

async function addGroupedReview(user: TestUser, landingPageId: string) {
  const [review, topic] = await Promise.all([
    createTestPost({ user, post_type: 'review' }),
    createTestTopic({ user }),
  ])
  await createTestLandingPageGroupedReviewItem(landingPageId, topic.id, review.id)
  return review.id
}

const pages: Array<{ name: string; indexable: boolean; addItems: AddItems }> = [
  { name: 'no items', indexable: false, addItems: async () => {} },
  {
    name: 'a profile link with an address',
    indexable: true,
    addItems: (user, id) =>
      addProfileLink(user, id, { link_type: 'url', url: 'https://example.com/me', name: 'Me' }),
  },
  {
    name: 'a profile link with only a handle',
    indexable: true,
    addItems: (user, id) => addProfileLink(user, id, { link_type: 'github', handle: 'octocat' }),
  },
  {
    name: 'a profile link without an address',
    indexable: false,
    addItems: (user, id) => createTestLandingPageProfileLinkItem(user.id, id),
  },
  {
    name: 'a link',
    indexable: true,
    addItems: (_user, id) => createTestLandingPageLinkItem(id, 'Link', 'https://example.com/link'),
  },
  {
    name: 'a link to a blocked site',
    indexable: false,
    addItems: async (_user, id) => {
      const hostname = `blocked-${crypto.randomUUID()}.example.com`
      await insertTestUrlHostname({ hostname, is_blocked: true })
      await createTestLandingPageLinkItem(id, 'Blocked', `https://${hostname}/page`)
    },
  },
  { name: 'a public review', indexable: true, addItems: addReview },
  {
    name: 'a review awaiting clearance',
    indexable: false,
    addItems: async (user, id) =>
      setTestPostClearanceStatus(await addReview(user, id), 'pending', user.id),
  },
  { name: 'a grouped public review', indexable: true, addItems: addGroupedReview },
  {
    name: 'a grouped review awaiting clearance',
    indexable: false,
    addItems: async (user, id) =>
      setTestPostClearanceStatus(await addGroupedReview(user, id), 'pending', user.id),
  },
  { name: 'a referral link', indexable: true, addItems: addReferralLink },
  {
    name: 'a referral link to a deleted program',
    indexable: false,
    addItems: async (user, id) => softDeleteTopic(await addReferralLink(user, id), user.id),
  },
  {
    name: 'a referral link to a merged program',
    indexable: false,
    addItems: async (user, id) => mergeProgram(user, await addReferralLink(user, id)),
  },
  { name: 'a grouped referral link', indexable: true, addItems: addGroupedReferralLink },
  {
    name: 'a grouped referral link to a deleted program',
    indexable: false,
    addItems: async (user, id) => softDeleteTopic(await addGroupedReferralLink(user, id), user.id),
  },
  {
    name: 'a grouped referral link to a merged program',
    indexable: false,
    addItems: async (user, id) => mergeProgram(user, await addGroupedReferralLink(user, id)),
  },
]

describe('landing page indexing', () => {
  it.each(pages)(
    'agrees with the sitemap for a page with $name',
    async ({ indexable, addItems }) => {
      const user = await createTestUser()
      const { landingPageId, slug } = await createTestLandingPage(user.id, 'Indexing')
      await addItems(user, landingPageId)

      const [page, entries] = await Promise.all([
        getPublicLandingPage(user.username!, slug),
        readSitemapFamilyPage('landing-pages', { highWaterId: landingPageId, limit: 1 }),
      ])

      expect({
        page: page?.is_search_indexable,
        sitemap: entries.some(entry => entry.id === landingPageId),
      }).toEqual({ page: indexable, sitemap: indexable })
    },
  )
})

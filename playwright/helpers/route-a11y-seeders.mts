import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
import {
  createTestDirectConversation,
  createTestDirectMessage,
  createTestLandingPage,
  createTestMembership,
  createTestModmailThread,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityInvite,
  insertTestCommunityMember,
  insertTestLinkPostBare,
  insertTestList,
} from '../../backend/test-helpers/index.mts'
import { insertQuestion } from '../../backend/test-helpers/data-stores/psql/community-application-answer-schema.mts'
import { insertTestCrawl } from '../../backend/test-helpers/entities/crawls.mts'
import { PLAYWRIGHT_PODCAST_CATEGORY_SLUG } from '../../backend/test-helpers/playwright-seed-podcasts.mts'
import { loginAsUser } from './auth.mts'
import { createCopyrightCaseFixture } from './create-copyright-case-fixture.mts'
import { insertTestReferralProgram } from './insert-test-referral-program.mts'
import { insertTestRssFeedCrawl } from './insert-test-rss-feed-crawl.mts'
import { insertTestRssFeed } from './insert-test-rss-feed.mts'
import { insertTestTopic } from './insert-test-topic.mts'
import type { SEEDED_A11Y_PATTERNS } from './route-sweep/index.mts'
import type { Page } from './test.mts'
import { seedTopicRecommendation } from './topic-recommendations.mts'

interface SeedContext {
  page: Page
  /** The signed-in administrator, new for each test. */
  admin: { id: string; username: string }
  cleanup: AsyncDisposableStack
}

type SeedPage = (context: SeedContext) => Promise<string>

async function createPerson(): Promise<string> {
  const username = `pw-a11y-${randomSuffix()}`
  return requireTestValue(await createTestUser({ username }), 'Expected a test user').id
}

async function createCommunity(ownerId: string, visibility: 'public' | 'private' = 'public') {
  const slug = `pw-a11y-${randomSuffix()}`
  const community = await insertTestCommunity({
    createdById: ownerId,
    slug,
    name: `A11y community ${slug}`,
    visibility,
  })
  await insertTestCommunityMember({ communityId: community.id, userId: ownerId, role: 'owner' })
  return { id: community.id, slug }
}

async function createSource() {
  const suffix = `pw-a11y-${randomSuffix()}`
  const topic = await insertTestTopic(`Source ${suffix}`, suffix, 'rss_feed')
  const feed = await insertTestRssFeed(topic.id, suffix)
  return { path: `/source/${topic.id}`, feed }
}

async function createSourceCrawl() {
  const { path, feed } = await createSource()
  const crawl = await insertTestRssFeedCrawl(feed.id)
  return { path: `${path}/crawls`, crawlId: crawl.id }
}

async function createCrawledUrl() {
  const { feed } = await createSource()
  const crawl = await insertTestCrawl({
    urlId: feed.homePageUrlId,
    statusCode: 200,
    markdown: 'A crawled page.',
    title: 'Crawled page',
  })
  return { path: `/url/${encodeURIComponent(`https://${feed.hostname}/`)}`, crawlId: crawl.id }
}

/** Only the person whose post was restricted may answer a notice. */
async function createNoticeForPoster(page: Page): Promise<string> {
  const { noticeId, poster } = await createCopyrightCaseFixture()
  await loginAsUser(page, poster.id)
  return `/copyright/notices/${noticeId}`
}

export const A11Y_PAGE_SEEDERS: Record<(typeof SEEDED_A11Y_PATTERNS)[number], SeedPage> = {
  '/bank-account/[id]/settings/behavior': async () => {
    const slug = `pw-a11y-${randomSuffix()}`
    const topic = await insertTestTopic(`Bank ${slug}`, slug, 'bank_account')
    return `/bank-account/${topic.id}/settings/behavior`
  },
  '/communities/[slug]/apply': async () => {
    const community = await createCommunity(await createPerson(), 'private')
    await insertQuestion(community.id)
    return `/communities/${community.slug}/apply`
  },
  '/communities/[slug]/settings/moderation/modmail/[threadId]': async ({ admin }) => {
    const [community, memberId] = await Promise.all([createCommunity(admin.id), createPerson()])
    const thread = await createTestModmailThread({
      communityId: community.id,
      subjectUserId: memberId,
      modUserId: admin.id,
    })
    return `/communities/${community.slug}/settings/moderation/modmail/${thread.id}`
  },
  '/communities/invite/[code]': async ({ admin }) => {
    const ownerId = await createPerson()
    const community = await createCommunity(ownerId, 'private')
    const invite = await insertTestCommunityInvite({
      communityId: community.id,
      invitedById: ownerId,
      invitedUserId: admin.id,
    })
    return `/communities/invite/${invite.code}`
  },
  '/copyright/notices/[id]': async () => {
    const { noticeId } = await createCopyrightCaseFixture()
    return `/copyright/notices/${noticeId}`
  },
  '/copyright/notices/[id]/appeal': async ({ page }) =>
    `${await createNoticeForPoster(page)}/appeal`,
  '/copyright/notices/[id]/counter-notice': async ({ page }) =>
    `${await createNoticeForPoster(page)}/counter-notice`,
  '/copyright/notices/[id]/guest': async () => {
    const { noticeId } = await createCopyrightCaseFixture()
    return `/copyright/notices/${noticeId}/guest`
  },
  '/landing/[idOrUsername]/[slug]/analytics': async ({ admin }) => {
    const { slug } = await createTestLandingPage(admin.id, 'A11y page')
    return `/landing/${admin.username}/${slug}/analytics`
  },
  '/link/[id]': async ({ admin }) => {
    const { slug } = await insertTestLinkPostBare({ createdById: admin.id })
    return `/link/${slug}`
  },
  '/list/[id]': async ({ admin }) => {
    const list = await insertTestList({ ownerUserId: admin.id, name: 'A11y list' })
    return `/list/${list.id}`
  },
  '/messages/[conversationId]': async ({ admin }) => {
    const senderId = await createPerson()
    const { id } = await createTestDirectConversation({ user1Id: admin.id, user2Id: senderId })
    await createTestDirectMessage({ conversationId: id, createdById: senderId, bodyText: 'Hello' })
    return `/messages/${id}`
  },
  '/messages/modmail/[communitySlug]/[threadId]': async ({ admin }) => {
    const ownerId = await createPerson()
    const community = await createCommunity(ownerId)
    const thread = await createTestModmailThread({
      communityId: community.id,
      subjectUserId: admin.id,
      modUserId: ownerId,
    })
    return `/messages/modmail/${community.slug}/${thread.id}`
  },
  '/my/landing-page/[slug]': async ({ admin }) => {
    const { slug } = await createTestLandingPage(admin.id, 'A11y page')
    return `/my/landing-page/${slug}`
  },
  '/my/landing-page/[slug]/analytics': async ({ admin }) => {
    await createTestMembership({ user_id: admin.id, plan: 'plus', status: 'active' })
    const { slug } = await createTestLandingPage(admin.id, 'A11y page')
    return `/my/landing-page/${slug}/analytics`
  },
  '/podcasts/[category]': async () => `/podcasts/${PLAYWRIGHT_PODCAST_CATEGORY_SLUG}`,
  '/referral-program/[id]/validations/[validationId]': async () => {
    const program = await insertTestReferralProgram(randomSuffix())
    return `/referral-program/${program.referralProgramTopicId}/validations/${program.validationId}`
  },
  '/source/[id]/crawls': async () => (await createSourceCrawl()).path,
  '/source/[id]/crawls/[crawlId]': async () => {
    const { path, crawlId } = await createSourceCrawl()
    return `${path}/${crawlId}`
  },
  '/source/[id]/settings/behavior': async () => `${(await createSource()).path}/settings/behavior`,
  '/source/[id]/settings/source': async () => `${(await createSource()).path}/settings/source`,
  '/topic-recommendations/[slug]/edit': async ({ page, cleanup }) => {
    const { postId } = await seedTopicRecommendation(page, cleanup)
    return `/topic-recommendations/${postId}/edit`
  },
  '/url/[urlValue]': async () => (await createCrawledUrl()).path,
  '/url/[urlValue]/crawls/[crawlId]': async () => {
    const { path, crawlId } = await createCrawledUrl()
    return `${path}/crawls/${crawlId}`
  },
}

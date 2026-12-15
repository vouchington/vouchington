import { test, protectPlaywrightHookTimeouts, type Page } from '../../helpers/test.mts'
import { createSiteModeratorUser, loginAsUser } from '../../helpers/auth.mts'
import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
import {
  assertRouteSweepBatch,
  buildPersonaSweepPlan,
  chunkItems,
  discoverAppRoutePatterns,
  ROUTE_SWEEP_PERSONAS,
  SEEDED_ROUTE_SWEEP_DEFAULTS,
  type RouteSweepFixtures,
  type RouteSweepPersona,
  type SweepRouteEntry,
} from '../../helpers/route-sweep/index.mts'
import {
  CONTRIBUTING_USER_AGE_MS,
  createTestMembership,
  createTestUserWithAge,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestPost,
} from '../../../backend/test-helpers/index.mts'
import { createTestTopic } from '../../../backend/test-helpers/entities/create-test-entities.mts'
import { createTestRssFeedItemWithUrl } from '../../../backend/test-helpers/entities/test-entities.mts'
import {
  insertTestStory,
  setTestItemStoryId,
} from '../../../backend/test-helpers/entities/stories.mts'
import { insertTestPostStory } from '../../../backend/test-helpers/entities/post-stories.mts'
import { insertTestRssFeed } from '../../helpers/insert-test-rss-feed.mts'

// In CI, two sequential routes can spend 22s navigating, hydrating and checking both widths.
const ROUTES_PER_TEST_BATCH = 2
const sweepPlan = buildPersonaSweepPlan(discoverAppRoutePatterns())

interface PersonaUsers {
  memberId: string
  plusId: string
  communityOwnerId: string
  siteModeratorId: string
}

const sweepState: { fixtures?: RouteSweepFixtures; personaUsers?: PersonaUsers } = {}

async function authenticatePersona(page: Page, persona: RouteSweepPersona): Promise<void> {
  if (persona === 'signed-out') {
    await page.context().clearCookies()
    return
  }
  const users = requireTestValue(sweepState.personaUsers, 'Expected sweep persona users')
  const userIdByPersona: Record<Exclude<RouteSweepPersona, 'signed-out'>, string> = {
    member: users.memberId,
    plus: users.plusId,
    'community-owner': users.communityOwnerId,
    'site-moderator': users.siteModeratorId,
  }
  await loginAsUser(page, userIdByPersona[persona])
}

async function assertPersonaBatch(
  page: Page,
  persona: RouteSweepPersona,
  batch: readonly SweepRouteEntry[],
): Promise<void> {
  await authenticatePersona(page, persona)
  const activeFixtures = requireTestValue(sweepState.fixtures, 'Expected sweep route fixtures')
  const routes = batch.map(entry => ({
    pattern: entry.pattern,
    path: entry.resolve(activeFixtures),
  }))
  await assertRouteSweepBatch(page, persona, routes)
}

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  const suffix = randomSuffix()

  const memberUsername = `pw-sweep-member-${suffix}`
  const member = requireTestValue(
    await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS, {
      username: memberUsername,
    }),
    'Failed to create sweep member user',
  )
  const plus = requireTestValue(
    await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS, { username: `pw-sweep-plus-${suffix}` }),
    'Failed to create sweep Plus user',
  )
  await createTestMembership({
    user_id: plus.id,
    plan: 'plus',
    status: 'active',
  })
  const communityOwner = requireTestValue(
    await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS, { username: `pw-sweep-owner-${suffix}` }),
    'Failed to create sweep community owner user',
  )
  const siteModerator = await createSiteModeratorUser()

  const communitySlug = `pw-sweep-comm-${suffix}`
  const community = await insertTestCommunity({
    name: `PW Sweep Community ${suffix}`,
    slug: communitySlug,
    createdById: communityOwner.id,
    should_allow_review_posts: true,
    should_allow_experience_posts: true,
  })
  await insertTestCommunityMember({
    communityId: community.id,
    userId: communityOwner.id,
    role: 'owner',
  })
  await insertTestCommunityMember({
    communityId: community.id,
    userId: member.id,
    role: 'member',
  })
  await insertTestCommunityMember({
    communityId: community.id,
    userId: plus.id,
    role: 'member',
  })

  const editableDiscussionId = await insertTestPost({
    title: `PW Sweep Editable Discussion ${suffix}`,
    slug: `pw-sweep-edit-${suffix}`,
    createdById: member.id,
    markdown: 'Editable discussion fixture for the Playwright route sweep.',
    postType: 'discussion',
  })

  // Story detail pages require a linked story row with a discoverable RSS feed item to be public.
  const storyTitle = `PW Sweep Story ${suffix}`
  const storySourceTopic = await createTestTopic({
    user: member,
    name: `PW Sweep Story Source ${suffix}`,
    slug: `pw-sweep-story-src-${suffix}`,
  })
  const storyFeed = await insertTestRssFeed(storySourceTopic.id, suffix)
  const story = await insertTestStory({ title: storyTitle })
  const storyFeedItem = await createTestRssFeedItemWithUrl(storyFeed.id)
  await setTestItemStoryId(storyFeedItem.id, story.id)
  const storyId = await insertTestPost({
    title: storyTitle,
    slug: `pw-sweep-story-${suffix}`,
    createdById: member.id,
    markdown: '',
    postType: 'story',
  })
  await insertTestPostStory(storyId, story.id, member.id)

  sweepState.personaUsers = {
    memberId: member.id,
    plusId: plus.id,
    communityOwnerId: communityOwner.id,
    siteModeratorId: siteModerator.id,
  }
  sweepState.fixtures = {
    ...SEEDED_ROUTE_SWEEP_DEFAULTS,
    communitySlug,
    editableDiscussionId,
    memberUsername,
    storyId,
  }
})

for (const persona of ROUTE_SWEEP_PERSONAS) {
  const batches = chunkItems(sweepPlan[persona], ROUTES_PER_TEST_BATCH)

  test.describe(persona, () => {
    for (const [batchIndex, batch] of batches.entries()) {
      const batchName = `batch ${batchIndex + 1} of ${batches.length}`

      test.describe(batchName, () => {
        test('passes desktop and 390px route invariants', async ({ page }) => {
          await assertPersonaBatch(page, persona, batch)
        })
      })
    }
  })
}

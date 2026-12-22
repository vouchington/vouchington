import { randomSuffix } from 'vouchington-tooling/playwright'
import {
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestCommunityPostReview,
  insertTestPost,
} from '../../../backend/test-helpers/index.mts'
import { TEST_USER_ID } from '../../../integration-tests/web/helpers/constants.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { expectStableLayout } from '../../helpers/layout-shift.mts'
import { expect, test, type Page } from '../../helpers/test.mts'

async function openCommunity(page: Page, scenario: 'posts' | 'empty' | 'moderator') {
  const viewer = await withCleanUser(page)
  const suffix = randomSuffix()
  const slug = `pw-layout-${suffix}`
  const { id: communityId } = await insertTestCommunity({
    slug,
    name: `PW Layout ${suffix}`,
    createdById: TEST_USER_ID,
    visibility: 'public',
  })
  await insertTestCommunityMember({ communityId, role: 'owner', userId: TEST_USER_ID })
  if (scenario === 'moderator') {
    await insertTestCommunityMember({ communityId, role: 'moderator', userId: viewer.id })
  }
  if (scenario !== 'empty') {
    const postId = await insertTestPost({
      communityId,
      createdById: TEST_USER_ID,
      title: `Community discussion ${suffix}`,
      slug: `community-discussion-${suffix}`,
      markdown: 'An approved community discussion.',
    })
    await insertTestCommunityPostReview({ communityId, postId, submittedById: TEST_USER_ID })
  }

  const session = await page.context().newCDPSession(page)
  await session.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  await navigateTo(page, `/communities/${slug}`)
  await page.waitForLoadState('load')
  await expect(page.getByTestId('community-nav-posts')).toBeVisible()
  await expect(page.getByTestId('community-moderators-aside')).toBeVisible()
  await expect(page.getByTestId('sidebar-site-footer')).toBeVisible()
}

test('signed-in community layout shift with posts', async ({ page }) => {
  await openCommunity(page, 'posts')
  await expect(page.getByTestId('post-card-root')).toBeVisible()
  await expectStableLayout(page)
})

test('signed-in community layout shift without posts', async ({ page }) => {
  await openCommunity(page, 'empty')
  await expect(page.getByTestId('empty-state')).toBeVisible()
  await expectStableLayout(page)
})

test('community layout shift for a moderator', async ({ page }) => {
  await openCommunity(page, 'moderator')
  await expect(page.getByTestId('community-nav-moderation')).toBeVisible()
  await expect(page.getByTestId('community-feed-start-discussion')).toBeVisible()
  await expect(page.getByTestId('post-card-root')).toBeVisible()
  await expectStableLayout(page)
})

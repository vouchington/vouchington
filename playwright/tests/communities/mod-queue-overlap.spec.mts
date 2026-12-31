import { randomSuffix } from '@vouchington/playwright'
import { featureFlagsConfig } from '../../../backend/services/feature-flags/config.mts'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestModerationReport,
  insertTestPendingCommunityPostReview,
  insertTestPost,
} from '../../../backend/test-helpers/index.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { setFeatureFlags } from '../../helpers/feature-flags.mts'
import { navigateTo, reloadPage, waitForBelowFoldHydration } from '../../helpers/hydration.mts'
import { expect, protectPlaywrightHookTimeouts, test, type Page } from '../../helpers/test.mts'

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  await featureFlagsConfig.waitForInitialization()
  await featureFlagsConfig.setFields({ moderationQueueClaims: true })
})

async function checkOverlappingWrites(page: Page, kind: 'post' | 'report') {
  const owner = await withCleanUser(page)
  await setFeatureFlags(page, { moderationQueueClaims: true })
  const member = await createTestUser()
  if (!member) throw new Error('Missing test member')
  const community = await insertTestCommunity({
    createdById: owner.id,
    post_approval_required_at: kind === 'post' ? new Date() : null,
  })
  const communityId = community.id
  await insertTestCommunityMember({ communityId, userId: owner.id, role: 'owner' })
  await insertTestCommunityMember({ communityId, userId: member.id })

  const seedRow = async () => {
    const slug = `queue-${randomSuffix()}`
    const postId = await insertTestPost({
      communityId,
      createdById: member.id,
      slug,
      title: slug,
      markdown: 'test',
    })
    if (kind === 'report') {
      return insertTestModerationReport({
        reporterUserId: owner.id,
        entityType: 'post',
        entityId: postId,
      })
    }
    await insertTestPendingCommunityPostReview({ communityId, postId, submittedById: member.id })
    return postId
  }
  const firstId = await seedRow()
  const secondId = await seedRow()
  await navigateTo(page, `/communities/${community.slug}/settings/moderation`)
  if (kind === 'post') await page.getByTestId('mod-queue-tab-posts').click()
  await waitForBelowFoldHydration(page)
  const first = page.locator(`[data-${kind}-id="${firstId}"]`)
  const second = page.locator(`[data-${kind}-id="${secondId}"]`)
  const endpoint = `**/api/v1/communities/${community.slug}/${kind}s/${firstId}/claim`
  for (const action of ['claim', 'release'] as const) {
    const button = `${action}-${kind}-button`
    const next = `${action === 'claim' ? 'release' : 'claim'}-${kind}-button`
    const gate = Promise.withResolvers<void>()
    await page.route(
      endpoint,
      async route => {
        await gate.promise
        await route.continue()
      },
      { times: 1 },
    )
    try {
      const pending = page.waitForRequest(endpoint)
      await first.getByTestId(button).click()
      expect((await pending).method()).toBe(action === 'claim' ? 'PUT' : 'DELETE')
      await second.getByTestId(button).click()
      await expect(second.getByTestId(next)).toBeEnabled()
      await expect(first.getByTestId(button)).toBeDisabled()
      await expect(first.getByTestId(button)).toHaveAttribute('aria-busy', 'true')
    } finally {
      gate.resolve()
    }
    await expect(first.getByTestId(next)).toBeEnabled()
  }
  await reloadPage(page)
}

test('a pending post claim or release stays busy while another row finishes', async ({ page }) => {
  await checkOverlappingWrites(page, 'post')
  await page.getByTestId('mod-queue-tab-posts').click()
  await expect(page.getByTestId('claim-post-button')).toHaveCount(2)
})

test('a pending report claim or release stays busy while another row finishes', async ({
  page,
}) => {
  await checkOverlappingWrites(page, 'report')
  await expect(page.getByTestId('claim-report-button')).toHaveCount(2)
})

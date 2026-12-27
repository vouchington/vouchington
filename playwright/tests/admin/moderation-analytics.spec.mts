import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { openRadixDropdown, randomSuffix, requireTestValue } from '@vouchington/playwright'
import { ADMIN_AUTH_STATE } from '../../helpers/auth-state.mts'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestModerationReport,
  insertTestPost,
} from '../../../backend/test-helpers/index.mts'

test.describe('Moderation Analytics — site (SA)', () => {
  test.use({ storageState: ADMIN_AUTH_STATE })

  test('admin changes moderation analytics date range and sees period update', async ({ page }) => {
    await navigateTo(page, '/admin/moderation-analytics')

    const dashboard = page.getByTestId('moderation-analytics-dashboard')
    const rangeTrigger = page.getByTestId('moderation-analytics-range')
    await expect(dashboard).toBeVisible()
    await expect(rangeTrigger).toBeVisible()
    await expect(rangeTrigger).toContainText('Last 30 days')
    await expect(page.getByTestId('moderation-analytics-card-reports')).toBeVisible()
    await expect(page.getByTestId('moderation-analytics-card-automod-actions')).toBeVisible()
    await expect(page.getByTestId('moderation-analytics-card-appeal-success')).toBeVisible()
    await expect(page.getByTestId('moderation-analytics-card-new-user-rejections')).toBeVisible()
    await expect(page.getByTestId('moderation-analytics-chart-queue-volume')).toBeVisible()
    await expect(page.getByTestId('moderation-analytics-chart-automod-performance')).toBeVisible()
    await expect(page.getByTestId('moderation-analytics-ministat-reviewed')).toBeVisible()
    await expect(
      page.getByTestId('moderation-analytics-ministat-false-positive-rate'),
    ).toBeVisible()
    await expect(page.getByTestId('moderation-analytics-list-rule-violations')).toBeVisible()
    await expect(page.getByTestId('moderation-analytics-list-automod-sources')).toBeVisible()
    await expect(page.getByTestId('moderation-analytics-list-confidence')).toBeVisible()
    await expect(page.getByTestId('moderation-analytics-workload')).toBeVisible()

    const periodText = dashboard.getByText(/\w{3} \d{1,2}, \d{4} to \w{3} \d{1,2}, \d{4}/)
    await expect(periodText).toBeVisible()
    const thirtyDayPeriod = requireTestValue(
      await periodText.textContent(),
      'Expected 30-day period range text',
    )

    await openRadixDropdown(rangeTrigger)
    await page.getByRole('option', { name: 'Last 7 days', exact: true }).click()

    await expect(page).toHaveURL('/admin/moderation-analytics?range=7d')
    await expect(rangeTrigger).toContainText('Last 7 days')
    await expect(periodText).not.toHaveText(thirtyDayPeriod)
    const sevenDayPeriod = requireTestValue(
      await periodText.textContent(),
      'Expected 7-day period range text',
    )

    await openRadixDropdown(rangeTrigger)
    await page.getByRole('option', { name: 'Last 90 days', exact: true }).click()

    await expect(page).toHaveURL('/admin/moderation-analytics?range=90d')
    await expect(rangeTrigger).toContainText('Last 90 days')
    await expect(periodText).not.toHaveText(sevenDayPeriod)
  })
})

test.describe('Moderation Analytics — community (CO/CM)', () => {
  let ownerUserId = ''
  let moderatorUserId = ''
  let communitySlug = ''

  test.beforeAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    const suffix = randomSuffix()

    const owner = requireTestValue(
      await createTestUser({ username: `analytics-owner-${suffix}` }),
      'Failed to create owner',
    )
    ownerUserId = owner.id

    const moderator = requireTestValue(
      await createTestUser({ username: `analytics-mod-${suffix}` }),
      'Failed to create moderator',
    )
    moderatorUserId = moderator.id

    const author = requireTestValue(
      await createTestUser({ username: `analytics-author-${suffix}` }),
      'Failed to create author',
    )
    const reporter = requireTestValue(
      await createTestUser({ username: `analytics-reporter-${suffix}` }),
      'Failed to create reporter',
    )

    communitySlug = `analytics-community-${suffix}`
    const community = await insertTestCommunity({
      createdById: owner.id,
      visibility: 'public',
      slug: communitySlug,
    })
    await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
    await insertTestCommunityMember({
      communityId: community.id,
      userId: moderator.id,
      role: 'moderator',
    })

    const daysAgoOffsets = [2, 15, 50]
    await Promise.all(
      daysAgoOffsets.map(async (daysAgo, index) => {
        const createdAt = new Date(Date.now() - daysAgo * 86_400_000)
        const postId = await insertTestPost({
          title: `Analytics reported post ${suffix}-${index}`,
          slug: `analytics-post-${suffix}-${index}`,
          createdById: author.id,
          markdown: `Seeded analytics report post ${index}.`,
          communityId: community.id,
          createdAt,
        })
        await insertTestModerationReport({
          reporterUserId: reporter.id,
          entityType: 'post',
          entityId: postId,
          communityId: community.id,
          reason: 'spam',
          createdAt,
        })
      }),
    )
  })

  test('community owner changes analytics date range and sees report count update', async ({
    page,
  }) => {
    await loginAsUser(page, ownerUserId)
    await navigateTo(page, `/communities/${communitySlug}/settings/moderation/analytics`)

    await expect(page.getByTestId('moderation-analytics-dashboard')).toBeVisible()
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
    const reportsCard = page.getByTestId('moderation-analytics-card-reports')
    const rangeTrigger = page.getByTestId('moderation-analytics-range')
    await expect(reportsCard.getByText('2', { exact: true })).toBeVisible()

    await openRadixDropdown(rangeTrigger)
    await page.getByRole('option', { name: 'Last 7 days', exact: true }).click()

    await expect(page).toHaveURL(
      `/communities/${communitySlug}/settings/moderation/analytics?range=7d`,
    )
    await expect(reportsCard.getByText('1', { exact: true })).toBeVisible()

    await openRadixDropdown(rangeTrigger)
    await page.getByRole('option', { name: 'Last 90 days', exact: true }).click()

    await expect(page).toHaveURL(
      `/communities/${communitySlug}/settings/moderation/analytics?range=90d`,
    )
    await expect(reportsCard.getByText('3', { exact: true })).toBeVisible()
  })

  test('community moderator changes analytics date range and sees report count update', async ({
    page,
  }) => {
    await loginAsUser(page, moderatorUserId)
    await navigateTo(page, `/communities/${communitySlug}/settings/moderation/analytics`)

    await expect(page.getByTestId('moderation-analytics-dashboard')).toBeVisible()
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
    const reportsCard = page.getByTestId('moderation-analytics-card-reports')
    const rangeTrigger = page.getByTestId('moderation-analytics-range')
    await expect(reportsCard.getByText('2', { exact: true })).toBeVisible()

    await openRadixDropdown(rangeTrigger)
    await page.getByRole('option', { name: 'Last 7 days', exact: true }).click()

    await expect(page).toHaveURL(
      `/communities/${communitySlug}/settings/moderation/analytics?range=7d`,
    )
    await expect(reportsCard.getByText('1', { exact: true })).toBeVisible()
  })
})

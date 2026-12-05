import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'
import { createSiteModeratorUser, loginAsUser } from '../../helpers/auth.mts'
import { submitPostReportViaDialog } from '../../helpers/report-post-dialog.mts'
import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
import { getCommunityBySlugOnly } from '../../../backend/services/communities/get.mts'
import {
  createTestUser,
  insertTestCommunityPostReview,
  insertTestModerationReport,
  insertTestPost,
  reviewPendingTestModerationReportsByPostSlugPrefixes,
} from '../../../backend/test-helpers/index.mts'

const POST_SLUG_PREFIX = 'sw-rpt-loop-post-'

test.describe('Site-wide moderation report loop', () => {
  test('member reports a Voucha Platform post; site moderator views cluster and follows target link', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    const postSlug = `${POST_SLUG_PREFIX}${suffix}`
    try {
      const platformCommunity = requireTestValue(
        await getCommunityBySlugOnly('voucha-platform'),
        'Expected seeded voucha-platform community',
      )
      const author = requireTestValue(
        await createTestUser({ username: `sw-loop-author-${suffix}` }),
        'Failed to create post author',
      )
      const reporter = requireTestValue(
        await createTestUser({ username: `sw-loop-reporter-${suffix}` }),
        'Failed to create reporter user',
      )
      const moderator = await createSiteModeratorUser()

      const postTitle = `Platform reported post ${suffix}`
      const postId = await insertTestPost({
        title: postTitle,
        slug: postSlug,
        createdById: author.id,
        communityId: platformCommunity.id,
        markdown: 'Post in Voucha Platform for site-wide moderation report loop.',
      })
      await insertTestCommunityPostReview({
        communityId: platformCommunity.id,
        postId,
        submittedById: author.id,
      })

      // 1. Member reports the Voucha Platform post through the UI dialog.
      await loginAsUser(page, reporter.id)
      const submitted = await submitPostReportViaDialog(page, postSlug, 'harassment')
      expect(submitted.status).toBe(201)
      await expect(submitted.dialog.getByTestId('report-success-message')).toBeVisible()

      // 2. Site moderator sees the cluster and role-appropriate links (no dead-end admin-only link).
      await loginAsUser(page, moderator.id)
      await navigateTo(page, '/reports')

      await expect(page.getByTestId('reports-cluster-list')).toBeVisible()
      const cluster = page.getByTestId('report-cluster-row').filter({ hasText: postTitle })
      await expect(cluster).toBeVisible()
      await expect(cluster).toContainText('harassment 1')
      await expect(cluster.getByTestId('report-cluster-open-admin')).toHaveCount(0)

      const targetLink = cluster.getByTestId('report-cluster-open-target')
      await expect(targetLink).toBeVisible()
      await expect(targetLink).toHaveAttribute('href', `/discussion/${postSlug}`)
      await targetLink.click()
      await expect(page).toHaveURL(new RegExp(`/discussion/${postSlug}$`))
      await expect(page.getByRole('heading', { level: 1 })).toContainText(postTitle)
    } finally {
      await reviewPendingTestModerationReportsByPostSlugPrefixes([postSlug])
    }
  })

  test('site moderator removes and restores a reported Voucha Platform post from the cluster', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    const postSlug = `${POST_SLUG_PREFIX}${suffix}`
    try {
      const platformCommunity = requireTestValue(
        await getCommunityBySlugOnly('voucha-platform'),
        'Expected seeded voucha-platform community',
      )
      const author = requireTestValue(
        await createTestUser({ username: `sw-loop-author-${suffix}` }),
        'Failed to create post author',
      )
      const reporter = requireTestValue(
        await createTestUser({ username: `sw-loop-reporter-${suffix}` }),
        'Failed to create reporter user',
      )
      const moderator = await createSiteModeratorUser()

      const postTitle = `Platform reported post ${suffix}`
      const postId = await insertTestPost({
        title: postTitle,
        slug: postSlug,
        createdById: author.id,
        communityId: platformCommunity.id,
        markdown: 'Post in Voucha Platform for site-wide moderation report loop.',
      })
      await insertTestCommunityPostReview({
        communityId: platformCommunity.id,
        postId,
        submittedById: author.id,
      })
      // The report dialog is covered by the test above; seed the report so this test spends its
      // budget on the removal and restore loop.
      await insertTestModerationReport({
        reporterUserId: reporter.id,
        entityType: 'post',
        entityId: postId,
        reason: 'harassment',
      })

      await loginAsUser(page, moderator.id)
      await navigateTo(page, '/reports')
      const clusterForRemove = page.getByTestId('report-cluster-row').filter({ hasText: postTitle })
      await expect(clusterForRemove).toBeVisible()

      const removeButton = clusterForRemove.getByTestId('report-cluster-staff-remove-post')
      await expect(removeButton).toBeEnabled()
      await removeButton.click()

      const removeConfirm = page.getByTestId('report-cluster-staff-remove-post-confirm')
      await expect(removeConfirm).toBeVisible()
      const removed = page.waitForResponse(
        response =>
          response.url().includes('/clearances') && response.request().method() === 'POST',
      )
      await removeConfirm.click()
      expect((await removed).status()).toBe(200)
      await expect(
        page.locator('[data-sonner-toast]').filter({ hasText: 'Post removed' }),
      ).toBeVisible()

      await loginAsUser(page, reporter.id)
      // ast-grep-ignore: playwright-no-mid-test-navigation -- switching from site moderator to member persona to verify the removed post returns 404
      await navigateTo(page, `/discussion/${postSlug}`)
      await expect(page.getByTestId('status-page-title')).toContainText('Page not found')

      // 4. Site moderator restores the post from the cluster; member sees it live again.
      await loginAsUser(page, moderator.id)
      // ast-grep-ignore: playwright-no-mid-test-navigation -- switching from member back to site moderator persona to restore the post from /reports
      await navigateTo(page, '/reports')
      const clusterForRestore = page
        .getByTestId('report-cluster-row')
        .filter({ hasText: postTitle })
      await expect(clusterForRestore).toBeVisible()

      const restoreButton = clusterForRestore.getByTestId('report-cluster-staff-restore-post')
      await expect(restoreButton).toBeEnabled()
      await restoreButton.click()

      const restoreConfirm = page.getByTestId('report-cluster-staff-restore-post-confirm')
      await expect(restoreConfirm).toBeVisible()
      const restored = page.waitForResponse(
        response =>
          response.url().includes('/clearances') && response.request().method() === 'POST',
      )
      await restoreConfirm.click()
      expect((await restored).status()).toBe(200)
      await expect(
        page.locator('[data-sonner-toast]').filter({ hasText: 'Post restored' }),
      ).toBeVisible()

      await loginAsUser(page, reporter.id)
      // ast-grep-ignore: playwright-no-mid-test-navigation -- switching from site moderator to member persona to verify the restored post is live again
      await navigateTo(page, `/discussion/${postSlug}`)
      await expect(page.getByRole('heading', { level: 1 })).toContainText(postTitle)
    } finally {
      await reviewPendingTestModerationReportsByPostSlugPrefixes([postSlug])
    }
  })
})

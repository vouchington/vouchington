/**
 * Admin-vs-moderator role boundary tests.
 *
 * Administrator: full staff access, can bulk-remove reports, can suspend users,
 *   can view /admin/modlog.
 * Moderator: can view /reports and /appeals with staff UI, CANNOT bulk remove
 *   reports (button present but disabled), CANNOT access /admin/modlog
 *   (redirected to /), CANNOT access /user/:id/admin (404).
 *
 * NOTE: /admin/modlog uses requireAdmin() on the frontend. The backend
 * /api/v1/admin/modlog route is also guarded by isAdminUser, so both layers
 * are consistent — moderators are blocked at both boundaries.
 */

import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test, type Page } from '../../helpers/test.mts'
import { createSiteModeratorUser, loginAsUser } from '../../helpers/auth.mts'
import { ADMIN_AUTH_STATE } from '../../helpers/auth-state.mts'
import { randomSuffix } from '@vouchington/playwright'
import {
  createTestUser,
  insertTestPost,
  insertTestModerationReport,
  deleteTestPost,
  reviewTestModerationReports,
  softDeleteUser,
} from '../../../backend/test-helpers/index.mts'

const flatReportsUrl = '/reports?cluster=none&sort=created_at_desc'
const clusterReportsUrl = '/reports?sort=created_at_desc'

async function loginAsModerator(page: Page, cleanup: AsyncDisposableStack) {
  const moderator = await createSiteModeratorUser()
  cleanup.defer(() => softDeleteUser(moderator.id))
  await loginAsUser(page, moderator.id)
}

async function seedTargetUser(cleanup: AsyncDisposableStack) {
  const target = await createTestUser()
  cleanup.defer(() => softDeleteUser(target.id))
  return target.id
}

async function seedReportedPost(cleanup: AsyncDisposableStack) {
  const targetUserId = await seedTargetUser(cleanup)
  const reporter = await createTestUser()
  cleanup.defer(() => softDeleteUser(reporter.id))

  const suffix = randomSuffix()
  const postTitle = `Site mod boundary post ${suffix}`
  const postId = await insertTestPost({
    title: postTitle,
    slug: `smod-post-${suffix}`,
    createdById: targetUserId,
    markdown: 'Content for site moderator boundary test.',
  })
  cleanup.defer(() => deleteTestPost(postId))

  const reportId = await insertTestModerationReport({
    reporterUserId: reporter.id,
    entityType: 'post',
    entityId: postId,
    reason: 'spam',
  })
  cleanup.defer(() => reviewTestModerationReports([reportId]))
  return postTitle
}

test.describe('site moderator — /reports access', () => {
  test('moderator sees the staff reports page heading', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    await loginAsModerator(page, cleanup)
    await navigateTo(page, clusterReportsUrl)

    await expect(page.getByTestId('reports-heading')).toBeVisible()
  })

  test('moderator sees the clustered reports list with staff UI', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    await loginAsModerator(page, cleanup)
    await navigateTo(page, clusterReportsUrl)

    await expect(page.getByTestId('reports-cluster-list')).toBeVisible()
  })

  test('moderator sees the flat reports list with staff sort options', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    await loginAsModerator(page, cleanup)
    await navigateTo(page, flatReportsUrl)

    await expect(page.getByTestId('reports-list')).toBeVisible()
    // Staff-only sort option is visible for moderators
    await expect(page.getByTestId('reports-sort-trigger')).toBeVisible()
  })
})

test.describe('site moderator — bulk-remove restriction', () => {
  test('moderator: Remove button is disabled, Dismiss is enabled after selecting a row', async ({
    page,
  }) => {
    await using cleanup = new AsyncDisposableStack()
    await loginAsModerator(page, cleanup)
    const reportedPostTitle = await seedReportedPost(cleanup)
    await navigateTo(page, flatReportsUrl)

    await expect(page.getByTestId('reports-list')).toBeVisible()

    const reportCheckbox = page
      .getByTestId('report-row')
      .filter({ hasText: reportedPostTitle })
      .getByTestId('report-row-checkbox')
    await expect(reportCheckbox).toBeVisible()
    await reportCheckbox.click()

    // Toolbar should now render (selectedCount > 0)
    await expect(page.getByTestId('moderation-selected-count')).toBeVisible()

    // Dismiss is available to moderators
    await expect(page.getByTestId('bulk-dismiss-button')).toBeEnabled()

    // Remove is disabled for moderators (admin-only action)
    const removeButton = page.getByTestId('bulk-remove-button')
    await expect(removeButton).toBeDisabled()
    await expect(removeButton).toHaveAttribute(
      'title',
      'Only administrators can bulk remove reported content.',
    )
  })
})

test.describe('site moderator — /appeals access', () => {
  test('moderator sees the appeals page heading', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    await loginAsModerator(page, cleanup)
    await navigateTo(page, '/appeals')

    await expect(page.getByTestId('appeals-heading')).toBeVisible()
  })
})

test.describe('site moderator — /admin/modlog access denied', () => {
  test('moderator is redirected away from /admin/modlog (admin-only)', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    await loginAsModerator(page, cleanup)
    await navigateTo(page, '/admin/modlog')

    // requireAdmin() redirects non-admins off /admin/modlog — assert we are
    // no longer on the modlog and that the modlog heading is gone, rather
    // than coupling to the home page's authenticated redirect target.
    await expect(page).not.toHaveURL(/\/admin\/modlog/)
    await expect(page.getByTestId('feed-title-dropdown-trigger')).toBeVisible()
    await expect(page.getByTestId('admin-modlog-heading')).toBeHidden()
  })
})

test.describe('site moderator — /user/:id/admin access denied', () => {
  test('moderator cannot access user admin panel (returns 404)', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    await loginAsModerator(page, cleanup)
    const targetUserId = await seedTargetUser(cleanup)
    await navigateTo(page, `/user/${targetUserId}/admin`)

    // notFound() renders the 404 status page — assert the positive condition first
    await expect(page.getByTestId('status-page-title')).toBeVisible()
    await expect(page.getByTestId('user-administration-title')).toBeHidden()
  })
})

test.describe('admin positive controls', () => {
  test.use({ storageState: ADMIN_AUTH_STATE })

  test('admin sees the staff reports page heading', async ({ page }) => {
    await navigateTo(page, clusterReportsUrl)

    await expect(page.getByTestId('reports-heading')).toBeVisible()
  })

  test('admin: bulk actions are enabled for a selected row and report their result', async ({
    page,
  }) => {
    await using cleanup = new AsyncDisposableStack()
    const reportedPostTitle = await seedReportedPost(cleanup)
    await navigateTo(page, flatReportsUrl)

    await expect(page.getByTestId('reports-list')).toBeVisible()

    const reportCheckbox = page
      .getByTestId('report-row')
      .filter({ hasText: reportedPostTitle })
      .getByTestId('report-row-checkbox')
    await expect(reportCheckbox).toBeVisible()
    await reportCheckbox.click()

    await expect(page.getByTestId('moderation-selected-count')).toBeVisible()
    await expect(page.getByTestId('bulk-remove-button')).toBeEnabled()
    await expect(page.getByTestId('bulk-dismiss-button')).toBeEnabled()
    await expect(page.getByTestId('bulk-action-toolbar-ban-user')).toBeVisible()
    await expect(page.getByTestId('bulk-action-toolbar-escalate')).toBeVisible()
    await expect(page.getByTestId('bulk-action-toolbar-clear')).toBeVisible()

    await page.getByTestId('bulk-dismiss-button').click()
    await expect(page.getByTestId('bulk-action-toolbar-confirm')).toBeVisible()
    await expect(page.getByTestId('bulk-action-toolbar-cancel')).toBeVisible()
    await page.getByTestId('bulk-action-toolbar-cancel').click()
    await page.getByTestId('bulk-action-toolbar-clear').click()
    await expect(page.getByTestId('moderation-selected-count')).toBeHidden()

    await reportCheckbox.click()
    await page.getByTestId('bulk-dismiss-button').click()
    await page.getByTestId('bulk-action-toolbar-confirm').click()

    // Every selected report succeeded, so nothing is left selected to hold the result.
    await expect(page.getByRole('status').filter({ hasText: '1 succeeded' })).toBeVisible()
    await expect(page.getByTestId('moderation-selected-count')).toBeHidden()
  })

  test('admin sees the appeals page heading', async ({ page }) => {
    await navigateTo(page, '/appeals')

    await expect(page.getByTestId('appeals-heading')).toBeVisible()
  })

  test('admin can access /admin/modlog', async ({ page }) => {
    await navigateTo(page, '/admin/modlog')

    await expect(page.getByTestId('admin-modlog-heading')).toBeVisible()
  })

  test('admin can access user admin panel', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    const targetUserId = await seedTargetUser(cleanup)
    await navigateTo(page, `/user/${targetUserId}/admin`)

    await expect(page.getByTestId('user-administration-title')).toBeVisible()
  })
})

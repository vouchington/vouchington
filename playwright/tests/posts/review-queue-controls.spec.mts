import { expect, test } from '../../helpers/test.mts'
import { ADMIN_AUTH_STATE } from '../../helpers/auth-state.mts'
import {
  navigateTo,
  randomSuffix,
  requireTestValue,
  waitForBelowFoldHydration,
} from 'vouchington-tooling/playwright'
import { createTestUser, insertTestPost } from '../../../backend/test-helpers/index.mts'

test.use({ storageState: ADMIN_AUTH_STATE })

test.describe('Review queue controls', () => {
  test('refresh reveals newly queued posts and approving removes a post from the queue', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    const author = requireTestValue(
      await createTestUser({ username: `pw-rq-approve-${suffix}` }),
      'Failed to create author',
    )

    await navigateTo(page, '/posts/review-queue')
    await waitForBelowFoldHydration(page)
    await expect(page.getByTestId('review-queue-heading')).toBeVisible()

    const approveTitle = `Review Queue Approve ${suffix}`
    await insertTestPost({
      title: approveTitle,
      slug: `pw-rq-approve-${suffix}`,
      createdById: author.id,
      markdown: 'Needs approval.',
      clearanceStatus: 'in_review',
    })

    await page.getByTestId('review-queue-header-refresh-review-queue').click()

    const titleLocator = page
      .getByTestId('review-queue-post-title')
      .filter({ hasText: approveTitle })
    await expect(titleLocator).toBeVisible()

    const row = page.getByRole('row').filter({ hasText: approveTitle })
    const approveBtn = row.getByTestId('review-queue-approve')

    const clearancePromise = page.waitForResponse(
      r => r.request().method() === 'POST' && r.url().includes('/clearances') && r.status() < 400,
    )
    await approveBtn.click()
    await clearancePromise

    await expect(
      page.locator('[data-sonner-toast]').filter({ hasText: 'Post approved' }),
    ).toBeVisible()
    await expect(titleLocator).not.toBeAttached()

    await page.reload()
    await expect(page.getByTestId('review-queue-heading')).toBeVisible()
    await expect(titleLocator).not.toBeAttached()
  })

  test('rejecting an in-review post updates its status to Rejected', async ({ page }) => {
    const suffix = randomSuffix()
    const author = requireTestValue(
      await createTestUser({ username: `pw-rq-reject-${suffix}` }),
      'Failed to create author',
    )
    const rejectTitle = `Review Queue Reject ${suffix}`
    await insertTestPost({
      title: rejectTitle,
      slug: `pw-rq-reject-${suffix}`,
      createdById: author.id,
      markdown: 'Needs rejection.',
      clearanceStatus: 'in_review',
    })

    await navigateTo(page, '/posts/review-queue')
    await waitForBelowFoldHydration(page)

    const row = page.getByRole('row').filter({ hasText: rejectTitle })
    await expect(row).toBeVisible()

    const clearancePromise = page.waitForResponse(
      r => r.request().method() === 'POST' && r.url().includes('/clearances') && r.status() < 400,
    )
    await row.getByTestId('review-queue-reject').click()
    await clearancePromise

    await expect(
      page.locator('[data-sonner-toast]').filter({ hasText: 'Post rejected' }),
    ).toBeVisible()
    await expect(row).toContainText('Rejected')
  })
})

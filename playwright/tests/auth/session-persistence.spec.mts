import { navigateTo, waitForBelowFoldHydration, reloadPage } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
import { loginAsUser } from '../../helpers/auth.mts'
import {
  CONTRIBUTING_USER_AGE_MS,
  createTestUserWithAge,
} from '../../../backend/test-helpers/index.mts'

test.describe('Session Persistence', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 })
  })

  test('session persists after page reloads and can create a discussion', async ({ page }) => {
    const user = requireTestValue(
      await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
      'Failed to create session-persistence contributor',
    )
    const userId = user.id

    // Login, then navigate to the feed (loginAsUser injects cookies but does not navigate).
    await loginAsUser(page, userId)
    await navigateTo(page, '/feed/news')
    await expect(page).toHaveURL(/\/feed\/news/)

    // Refresh the page — session should persist
    await reloadPage(page)
    await page.waitForLoadState('load')
    await waitForBelowFoldHydration(page)
    await expect(page).toHaveURL(/\/feed\/news/)

    await page.getByTestId('navbar-write-button').click()
    await expect(page.getByTestId('write-dialog-link-discussions-create')).toBeVisible()
    await page.getByTestId('write-dialog-link-discussions-create').click()
    await expect(page).toHaveURL('/discussions/create')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('New Discussion')

    // Refresh on create page — should stay authenticated, not redirect to login
    await reloadPage(page)
    await page.waitForLoadState('load')
    await waitForBelowFoldHydration(page)
    await expect(page).toHaveURL('/discussions/create')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('New Discussion')

    // Create a discussion with a title and content
    const title = `Test Discussion ${randomSuffix()}`
    await page.getByTestId('post-form-title-input').fill(title)
    await page
      .getByTestId('post-form-content-textarea')
      .fill('This is a test discussion created by Playwright.')
    await page.getByTestId('post-form-submit').click()

    // Should redirect to the created discussion page
    await expect(page).toHaveURL(/\/discussion\//)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(title)
  })

  test.describe('Automatic session renewal', () => {
    test.beforeEach(async ({ page }) => {
      const user = requireTestValue(
        await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
        'Failed to create renewal contributor',
      )
      await loginAsUser(page, user.id)
    })

    test('returns to an interactive protected form after coordinated renewal', async ({ page }) => {
      // ast-grep-ignore: playwright-no-query-string-navigation -- /session-renewal?next=... trampoline redirect deep link is the feature under test
      await navigateTo(page, '/session-renewal?next=%2Fdiscussions%2Fcreate')
      await expect(page).toHaveURL('/discussions/create')
      await expect(page.getByRole('heading', { level: 1 })).toContainText('New Discussion')
      await waitForBelowFoldHydration(page)
      const title = `Renewed session ${randomSuffix()}`
      await page.getByTestId('post-form-title-input').pressSequentially(title)
      await expect(page.getByTestId('post-form-title-input')).toHaveValue(title)
    })
  })
})

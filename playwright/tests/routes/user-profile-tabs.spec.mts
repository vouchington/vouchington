import { expect, test } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { TEST_USER_USERNAME } from '../../helpers/auth.mts'
import { navigateTo } from 'vouchington-tooling/playwright'

test.describe('User Profile Sub-Pages', () => {
  test.use({ storageState: AUTH_STATE })

  test('switches through Posts sub-tabs via menubar', async ({ page }) => {
    await navigateTo(page, `/user/${TEST_USER_USERNAME}`)

    await page.getByTestId('user-profile-tab-posts').click()
    await expect(page.getByTestId('user-profile-subpill-reviews')).toBeVisible()
    await page.getByTestId('user-profile-subpill-reviews').click()
    await expect(page).toHaveURL(new RegExp(`/user/${TEST_USER_USERNAME}/reviews$`))
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()

    await page.getByTestId('user-profile-tab-posts').click()
    await expect(page.getByTestId('user-profile-subpill-discussions')).toBeVisible()
    await page.getByTestId('user-profile-subpill-discussions').click()
    await expect(page).toHaveURL(new RegExp(`/user/${TEST_USER_USERNAME}/discussions$`))
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()

    await page.getByTestId('user-profile-tab-posts').click()
    await expect(page.getByTestId('user-profile-subpill-comments')).toBeVisible()
    await page.getByTestId('user-profile-subpill-comments').click()
    await expect(page).toHaveURL(new RegExp(`/user/${TEST_USER_USERNAME}/comments$`))
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
  })

  test('switches through Friends sub-tabs via menubar', async ({ page }) => {
    await navigateTo(page, `/user/${TEST_USER_USERNAME}`)

    await page.getByTestId('user-profile-tab-friends').click()
    await expect(page.getByTestId('user-profile-subpill-users-followers')).toBeVisible()
    await page.getByTestId('user-profile-subpill-users-followers').click()
    await expect(page).toHaveURL(new RegExp(`/user/${TEST_USER_USERNAME}/users/followers$`))
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()

    await page.getByTestId('user-profile-tab-friends').click()
    await expect(page.getByTestId('user-profile-subpill-users-following')).toBeVisible()
    await page.getByTestId('user-profile-subpill-users-following').click()
    await expect(page).toHaveURL(new RegExp(`/user/${TEST_USER_USERNAME}/users/following$`))
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
  })

  test('switches through Topics and Sources tabs via menubar', async ({ page }) => {
    await navigateTo(page, `/user/${TEST_USER_USERNAME}`)

    await page.getByTestId('user-profile-tab-topics').click()
    await expect(page).toHaveURL(`/user/${TEST_USER_USERNAME}/topics/following`)
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()

    await page.getByTestId('user-profile-tab-sources').click()
    await expect(page.getByTestId('user-profile-subpill-sources-all')).toBeVisible()
    await page.getByTestId('user-profile-subpill-sources-all').click()
    await expect(page).toHaveURL(`/user/${TEST_USER_USERNAME}/rss-feeds/following`)
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
  })
})

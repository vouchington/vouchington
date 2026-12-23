import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { test, expect, type Page, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { loginAsTestUser, loginAsUser } from '../../helpers/auth.mts'
import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
import { insertTestPost, createTestUser } from '../../../backend/test-helpers/index.mts'

const TEST_USER_ID = '019f0000-0000-7000-8000-000000000000'

let postId: string
let cardSlug = ''
let cardQuery = ''
let suffix = ''

function waitForPostSaveResponse(page: Page) {
  return page.waitForResponse(
    response =>
      response.url().includes(`/api/v1/bookmarks/post/${postId}/save`) && response.status() < 400,
  )
}

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  suffix = randomSuffix()
  postId = await insertTestPost({
    title: `Post Save Test ${suffix}`,
    slug: `pw-post-save-${suffix}`,
    createdById: TEST_USER_ID,
    markdown: 'Post save feature test content.',
    postType: 'discussion',
  })
  cardQuery = `savecard${randomSuffix()}`
  cardSlug = `pw-post-save-card-${cardQuery}`
  await insertTestPost({
    title: `Post save card ${cardQuery}`,
    slug: cardSlug,
    createdById: TEST_USER_ID,
    markdown: 'Post save card visibility fixture.',
    postType: 'discussion',
  })
})

test.describe('Post Save', () => {
  test('signed-out user sees no Save button on post card or post detail', async ({ page }) => {
    await navigateTo(page, `/discussion/${postId}`)

    await expect(page.getByTestId('post-detail-heading')).toBeVisible()
    await expect(page.getByTestId('post-save-button')).toHaveCount(0)
  })

  test('signed-in user can save a post and reload to confirm persistence', async ({ page }) => {
    await loginAsTestUser(page)
    await navigateTo(page, `/discussion/${postId}`)

    const saveButton = page.getByTestId('post-save-button')
    await expect(saveButton).toBeVisible()

    const savePromise = waitForPostSaveResponse(page)
    await saveButton.click()
    await savePromise

    // Button should reflect active/saved state
    await expect(saveButton).toHaveAttribute('aria-pressed', 'true')

    // Reload and verify persistence
    await reloadPage(page)
    await expect(page.getByTestId('post-save-button')).toHaveAttribute('aria-pressed', 'true')
  })

  test('keeps the keyboard focus on the Save button after its request', async ({ page }) => {
    const member = requireTestValue(await createTestUser(), 'Failed to create test user')
    await loginAsUser(page, member.id)
    await navigateTo(page, `/discussion/${postId}`)

    const saveButton = page.getByTestId('post-save-button')
    await saveButton.press('Enter')
    await expect(saveButton).toHaveAttribute('aria-pressed', 'true')
    await expect(saveButton).toBeEnabled()
    await expect(saveButton).toBeFocused()
  })

  test('card Save button visible for signed-in users, absent for signed-out', async ({ page }) => {
    const card = page
      .getByTestId('post-card-root')
      .and(page.locator(`[data-post-slug="${cardSlug}"]`))
    await navigateTo(page, '/discussions')

    await page.getByRole('combobox', { name: 'Sort list' }).press(' ')
    await page.getByRole('option', { name: 'New', exact: true }).click()
    await expect(page).toHaveURL(url => url.searchParams.get('sort') === 'new')

    await page.getByLabel('Search list').fill(cardQuery)
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await expect(page).toHaveURL(
      url => url.searchParams.get('sort') === 'new' && url.searchParams.get('q') === cardQuery,
    )

    await expect(card).toBeVisible()
    await expect(card.getByTestId('post-card-save-button')).toHaveCount(0)

    await loginAsTestUser(page)
    await reloadPage(page)
    await expect(card).toBeVisible()
    await expect(card.getByTestId('post-card-save-button')).toBeVisible()
  })

  test('signed-in user can unsave a post and reload to confirm inactive', async ({ page }) => {
    const user = requireTestValue(
      await createTestUser({ username: `pw-unsave-${suffix}` }),
      'Failed to create test user',
    )
    await loginAsUser(page, user.id)
    await navigateTo(page, `/discussion/${postId}`)

    const saveButton = page.getByTestId('post-save-button')
    await expect(saveButton).toBeVisible()

    // Save first
    const savePromise = waitForPostSaveResponse(page)
    await saveButton.click()
    await savePromise
    await expect(saveButton).toHaveAttribute('aria-pressed', 'true')

    // Unsave
    const unsavePromise = waitForPostSaveResponse(page)
    await saveButton.click()
    await unsavePromise
    await expect(saveButton).toHaveAttribute('aria-pressed', 'false')

    // Reload and verify inactive
    await reloadPage(page)
    await expect(page.getByTestId('post-save-button')).toHaveAttribute('aria-pressed', 'false')
  })
})

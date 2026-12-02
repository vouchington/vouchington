import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import {
  navigateTo,
  openRadixDropdown,
  randomSuffix,
  waitForBelowFoldHydration,
} from 'vouchington-tooling/playwright'
import { ADMIN_AUTH_STATE } from '../../helpers/auth-state.mts'
import {
  createTestUser,
  insertTestPost,
  suspendTestUser,
} from '../../../backend/test-helpers/index.mts'

let suspendedUserId = ''
let unsuspendUserId = ''
let suspendedPostSlug = ''
let regularPostSlug = ''

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  const random = randomSuffix()
  const usernameSuffix = random.replaceAll(/\d/g, digit => 'abcdefghij'[Number(digit)])

  const suspendedUser = await createTestUser({ username: `susp-e-two-e-${usernameSuffix}` })
  if (!suspendedUser) throw new Error('Failed to create suspended user')
  suspendedUserId = suspendedUser.id

  const regularUser = await createTestUser({ username: `susp-regular-e-two-e-${usernameSuffix}` })
  if (!regularUser) throw new Error('Failed to create regular user')

  // Separate user seeded for the unsuspend test so it doesn't race with the suspended-status assertions
  const unsuspendUser = await createTestUser({ username: `susp-unsuspend-e2e-${usernameSuffix}` })
  if (!unsuspendUser) throw new Error('Failed to create unsuspend user')
  unsuspendUserId = unsuspendUser.id

  suspendedPostSlug = `susp-post-e2e-${random}`
  await insertTestPost({
    createdById: suspendedUser.id,
    title: `Suspended user post ${random}`,
    slug: suspendedPostSlug,
    markdown: `This post is from a suspended user ${random}`,
  })

  regularPostSlug = `regular-post-e2e-${random}`
  await insertTestPost({
    createdById: regularUser.id,
    title: `Regular user post ${random}`,
    slug: regularPostSlug,
    markdown: `This post is from a regular user ${random}`,
  })

  await suspendTestUser(suspendedUser.id)
  await suspendTestUser(unsuspendUser.id)
})

test.describe('User Suspension — Content Visibility', () => {
  test("suspended user's posts are hidden from the public /posts feed", async ({ page }) => {
    await navigateTo(page, '/posts')
    await waitForBelowFoldHydration(page)

    const sortTrigger = page.getByRole('combobox', { name: 'Sort list' })
    await expect(sortTrigger).toBeVisible()
    await openRadixDropdown(sortTrigger)
    const newOption = page.getByRole('option', { name: 'New' })
    await expect(newOption).toBeAttached()
    await newOption.click()
    await expect(page).toHaveURL(/[?&]sort=new(?:&|$)/)
    await expect(sortTrigger).toContainText('New')

    // The regular user's post should appear (post links use the post slug in href)
    const regularPostLink = page.locator(`a[href*="${regularPostSlug}"]`)
    await expect(regularPostLink).not.toHaveCount(0)

    // The suspended user's post should NOT appear
    const suspendedPostLink = page.locator(`a[href*="${suspendedPostSlug}"]`)
    await expect(suspendedPostLink).toHaveCount(0)
  })

  test("suspended user's profile page still loads", async ({ page }) => {
    await navigateTo(page, `/user/${suspendedUserId}`)

    // Profile page should render (200, not a 404 error page)
    await expect(page.locator('body')).not.toContainText('Page not found')
  })
})

test.describe('User Suspension — Admin Panel', () => {
  test.use({ storageState: ADMIN_AUTH_STATE })

  test('admin can view the user admin panel', async ({ page }) => {
    await navigateTo(page, `/user/${suspendedUserId}/admin`)

    await expect(page.getByTestId('user-administration-title')).toBeVisible()
    await expect(page.getByTestId('user-admin-status-badge')).toBeVisible()
  })

  test('admin sees suspended status badge for suspended user', async ({ page }) => {
    await navigateTo(page, `/user/${suspendedUserId}/admin`)

    await expect(page.getByTestId('user-admin-status-badge')).toContainText('Suspended')
  })

  test('admin can unsuspend a suspended user', async ({ page }) => {
    await navigateTo(page, `/user/${unsuspendUserId}/admin`)

    const unsuspendButton = page.getByTestId('user-admin-unsuspend-button')
    await expect(unsuspendButton).toBeVisible()
    await unsuspendButton.click()

    await expect(page.getByTestId('user-admin-status-badge')).toContainText('Active')
  })
})

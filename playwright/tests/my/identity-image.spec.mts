import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, type Page } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { TEST_PNG } from 'vouchington-tooling/playwright'
import {
  insertTestImage,
  markImageDeleted,
} from '../../../backend/test-helpers/entities/images.mts'
import { allowTestUserProfileImageDelivery } from '../../../backend/test-helpers/entities/image-surface-placements.mts'
import { setTestUserProfileImage } from '../../../backend/test-helpers/entities/media-surface-writes.mts'
import { createTestUser, softDeleteUser } from '../../../backend/test-helpers/entities/users.mts'
import { invalidate } from '../../../backend/services/entity-cache/index.mts'

async function createIdentityUser(cleanup: AsyncDisposableStack) {
  const user = await createTestUser()
  cleanup.defer(async () => {
    await softDeleteUser(user.id)
    await invalidate.users(user.id)
  })
  return user
}

async function seedProfileImage(page: Page, userId: string, cleanup: AsyncDisposableStack) {
  const imageId = await insertTestImage(userId)
  cleanup.defer(() => markImageDeleted(imageId))
  cleanup.defer(() => setTestUserProfileImage(userId, null))
  await setTestUserProfileImage(userId, imageId)
  await allowTestUserProfileImageDelivery({ userId, imageId })

  // The fixture creates a database asset. Supply its bytes at the image delivery boundary.
  await page.route(
    url => url.pathname.startsWith('/images/placements/') && url.pathname.endsWith(`/${imageId}`),
    route => route.fulfill({ body: TEST_PNG, contentType: 'image/png', status: 200 }),
  )
}

test.describe('Identity Profile Image', () => {
  test('shows profile image section with upload button', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    const user = await createIdentityUser(cleanup)
    await loginAsUser(page, user.id)
    await navigateTo(page, '/my/identity')
    await expect(page.getByTestId('identity-profile-image-heading')).toBeVisible()

    await expect(page.getByTestId('identity-profile-image-upload')).toBeAttached()
    const uploadButton = page.getByTestId('identity-profile-image-upload-trigger')
    await expect(uploadButton).toBeVisible()
  })

  test('shows avatar preview when profile image is already set', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    const user = await createIdentityUser(cleanup)
    await seedProfileImage(page, user.id, cleanup)
    await loginAsUser(page, user.id)
    await navigateTo(page, '/my/identity')

    const avatar = page.getByRole('main').getByTestId('user-avatar')
    await expect(avatar.getByRole('img', { name: user.username ?? '', exact: true })).toBeVisible()
    await expect(page.getByTestId('identity-profile-image-remove')).toBeVisible()
  })

  test('removes profile image when clicking remove', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    const user = await createIdentityUser(cleanup)
    await seedProfileImage(page, user.id, cleanup)
    await loginAsUser(page, user.id)
    await navigateTo(page, '/my/identity')

    // Remove button should be visible (image is seeded)
    await expect(page.getByTestId('identity-profile-image-remove')).toBeVisible()

    // Click remove
    await page.getByTestId('identity-profile-image-remove').click()
    await expect(page.locator('[data-sonner-toast][data-type="success"]')).toContainText(
      /profile image removed/i,
    )

    // Remove button should be gone
    await expect(page.getByTestId('identity-profile-image-remove')).toBeHidden()
  })
})

import { test, expect } from '../../helpers/test.mts'
import { randomSuffix, requireTestValue } from '@vouchington/playwright'
import { navigateTo } from '../../helpers/hydration.mts'
import { ADMIN_AUTH_STATE } from '../../helpers/auth-state.mts'
import { TEST_USER_USERNAME } from '../../helpers/auth.mts'
import { createTestUser } from '../../../backend/test-helpers/index.mts'
import { setUserVerificationFields } from '../../../backend/test-helpers/entities/identity-verification.mts'
import { insertTestBlueskyLinkedAccount } from '../../../backend/test-helpers/entities/bluesky-linked-accounts.mts'
import { invalidate } from '../../../backend/services/entity-cache/invalidate.mts'

test.describe('Profile header actions', () => {
  test('verified user profile renders identity-verified-badge and opens dialog on click', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    const user = requireTestValue(
      await createTestUser({ username: `verified-badge-${suffix}` }),
      'Failed to create verified test user',
    )
    await setUserVerificationFields(user.id, {
      verificationStatus: 'verified',
      verifiedBadgeVisible: true,
      publicVerifiedNameDisplay: 'first_name_last_initial',
      verifiedFirstName: 'Alex',
      verifiedLastNameInitial: 'V',
      verifiedFullName: 'Alex Verified',
    })
    await invalidate.users(user.id)

    await navigateTo(page, `/user/${user.username}`)

    const badge = page.getByTestId('identity-verified-badge')
    await expect(badge).toBeVisible()
    await badge.click()

    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText('ID Verified')
  })

  test('shows a new member who has not chosen a username as unnamed, not deleted', async ({
    page,
  }) => {
    const user = requireTestValue(
      await createTestUser({ noUsername: true }),
      'Failed to create a test user without a username',
    )

    await navigateTo(page, `/user/${user.id}`)

    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Unnamed user')
    await expect(page).toHaveTitle(/Unnamed user/)
  })

  test('profile links the verified Bluesky account', async ({ page }) => {
    const user = requireTestValue(
      await createTestUser({ username: `bluesky-profile-${randomSuffix()}` }),
      'Failed to create Bluesky test user',
    )
    const linked = await insertTestBlueskyLinkedAccount({
      userId: user.id,
      handle: 'playwright-profile.bsky.social',
    })

    await navigateTo(page, `/user/${user.username}`)

    const link = page.getByTestId('profile-bluesky-link')
    await expect(link).toContainText('@playwright-profile.bsky.social')
    await expect(link).toHaveAttribute('href', `https://bsky.app/profile/${linked.bluesky_did}`)
  })

  test.describe('owner and admin profile header controls', () => {
    test.use({ storageState: ADMIN_AUTH_STATE })

    test('owner copies landing page link and navigates to editor via share banner', async ({
      page,
    }) => {
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
      await navigateTo(page, `/user/${TEST_USER_USERNAME}`)

      const copyButton = page.getByTestId('share-landing-page-banner-copy-link')
      const editLink = page.getByTestId('share-landing-page-banner-edit')
      await expect(copyButton).toBeVisible()
      await expect(editLink).toBeVisible()

      await copyButton.click()
      await expect(copyButton).toContainText('Copied')

      await editLink.click()
      await expect(page).toHaveURL('/my/landing-pages')
      await expect(page.getByTestId('settings-page-header')).toBeVisible()
    })

    test('admin navigates from user profile header to user admin page', async ({ page }) => {
      await navigateTo(page, `/user/${TEST_USER_USERNAME}`)

      await page.getByTestId('user-profile-header-admin').click()

      await expect(page).toHaveURL(`/user/${TEST_USER_USERNAME}/admin`)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    })
  })
})

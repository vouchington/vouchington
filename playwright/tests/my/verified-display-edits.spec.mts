import { test, expect } from '../../helpers/test.mts'
import { loginAsUser, withCleanUser } from '../../helpers/auth.mts'
import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { invalidate } from '../../../backend/services/entity-cache/invalidate.mts'
import { setUserVerificationFields } from '../../../backend/test-helpers/entities/identity-verification.mts'

test('saving the badge in an older tab keeps the verified name hidden', async ({
  page,
  withMonitoredPage,
}) => {
  const path = '/my/identity-verification'
  const user = await withCleanUser(page)
  const full = 'Parker Example'
  await setUserVerificationFields(user.id, {
    verificationStatus: 'verified',
    verifiedBadgeVisible: true,
    publicVerifiedNameDisplay: 'full_name',
    verifiedFirstName: 'Parker',
    verifiedLastNameInitial: 'E',
    verifiedFullName: full,
  })
  await invalidate.users(user.id)
  await navigateTo(page, path)
  await withMonitoredPage(async older => {
    await loginAsUser(older, user.id)
    await navigateTo(older, path)
    const name = older.getByTestId('name-display-select')
    const badge = older.getByTestId('badge-visible-toggle')
    const save = older.getByTestId('save-preferences-button')
    await expect(name).toContainText(/full name/i)
    await expect(save).toBeDisabled()
    await withMonitoredPage(async reader => {
      await withCleanUser(reader)
      await navigateTo(reader, `/user/${user.username}`)
      const header = reader.getByTestId('user-profile-header')
      await expect(header).toContainText(full)
      await page.getByTestId('name-display-select').click()
      await page.getByRole('option', { name: /hidden/i }).click()
      await page.getByTestId('save-preferences-button').click()
      await expect(page.getByTestId('identity-display-preferences-success')).toBeVisible()
      const url = '**/api/v1/my/identity-verification/display-preferences'
      const gate = Promise.withResolvers<void>()
      await older.route(
        url,
        async route => {
          await gate.promise
          await route.continue()
        },
        { times: 1 },
      )
      await badge.click()
      const sent = older.waitForRequest(url)
      try {
        await save.click()
        expect((await sent).postDataJSON()).toStrictEqual({ is_verified_badge_visible: false })
        await expect(name).toBeDisabled()
        await expect(badge).toBeDisabled()
      } finally {
        gate.resolve()
      }
      await expect(older.getByTestId('identity-display-preferences-success')).toBeVisible()
      await expect(name).toContainText(/hidden/i)
      await badge.click()
      await save.click()
      await expect(older.getByTestId('identity-display-preferences-success')).toBeVisible()
      await reloadPage(reader)
      await expect(header).toBeVisible()
      await expect(header).not.toContainText(full)
      await reloadPage(page)
      await expect(page.getByTestId('name-display-select')).toContainText(/hidden/i)
    })
  })
})

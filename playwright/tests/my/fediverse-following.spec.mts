import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { setFeatureFlags } from '../../helpers/feature-flags.mts'

test('a person turns on fediverse following and it stays on', async ({ page }) => {
  const user = await withCleanUser(page)
  await setFeatureFlags(page, { fediverse: true })
  await navigateTo(page, '/my/identity')

  const toggle = page.getByTestId('fediverse-following-toggle')
  await expect(toggle).not.toBeChecked()
  await expect(page.getByTestId('fediverse-following-address')).toHaveText(
    `@${user.username}@voucha.ai`,
  )

  const saved = page.waitForResponse(
    response =>
      response.url().endsWith(`/api/v1/users/${user.id}`) &&
      response.request().method() === 'PATCH',
  )
  await toggle.click()
  expect((await saved).ok()).toBe(true)

  await reloadPage(page)
  await expect(toggle).toBeChecked()
})

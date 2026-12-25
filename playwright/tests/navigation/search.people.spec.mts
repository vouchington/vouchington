import { loginAsUser } from '../../helpers/auth.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { expect, protectPlaywrightHookTimeouts, test } from '../../helpers/test.mts'
import { createTestUser } from '../../../backend/test-helpers/index.mts'

const username = `person${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`
let viewerId: string

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  const [viewer] = await Promise.all([createTestUser(), createTestUser({ username })])
  if (!viewer) throw new Error('Failed to create the search viewer')
  viewerId = viewer.id
})

test('opens a profile found by username in the top bar', async ({ page }) => {
  await loginAsUser(page, viewerId)
  await navigateTo(page, '/')
  await page.keyboard.press('ControlOrMeta+k')
  await page.getByTestId('search-input').fill(`@${username}`)
  await page.getByTestId('search-tab-people').click()

  await page.getByTestId('search-group-people').getByText(`@${username}`).click()

  await expect(page).toHaveURL(new RegExp(`/user/${username}`))
})

import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'

test.use({ storageState: { cookies: [], origins: [] } })

test('signed-out moderators return to evaluations after login', async ({ page }) => {
  const slug = 'eval-access'
  await navigateTo(page, `/communities/${slug}/settings/moderation/evals`)
  await expect(page).toHaveURL(/login.*moderation.*evals/)
})

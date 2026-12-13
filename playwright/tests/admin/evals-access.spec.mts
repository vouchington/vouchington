import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'

test.use({ storageState: { cookies: [], origins: [] } })

test('signed-out visitors cannot open admin evaluations', async ({ page }) => {
  await navigateTo(page, '/admin/evals')
  await expect(page).not.toHaveURL(/\/admin\/evals/)
})

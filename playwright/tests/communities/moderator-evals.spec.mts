import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
import { createTestUser, insertTestCommunity } from '../../../backend/test-helpers/index.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'

test.use({ storageState: { cookies: [], origins: [] } })

test('signed-out moderators return to evaluations after login', async ({ page }) => {
  const slug = `eval-access-${randomSuffix()}`
  const owner = requireTestValue(await createTestUser({ username: slug }), 'Missing owner')
  await insertTestCommunity({ createdById: owner.id, slug, name: slug })
  await navigateTo(page, `/communities/${slug}/settings/moderation/evals`)
  await expect(page).toHaveURL(/login.*moderation.*evals/)
})

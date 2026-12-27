import {
  CONTRIBUTING_USER_AGE_MS,
  createTestUserWithAge,
} from '../../../backend/test-helpers/index.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'

test.describe('Unsaved post text', () => {
  test('asks before a site link drops a review, and leaves when told to', async ({ page }) => {
    // The shared test account cannot write reviews.
    const contributor = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    await loginAsUser(page, contributor!.id)
    await navigateTo(page, '/reviews/create')
    const content = page.getByTestId('post-form-content-textarea')
    await expect(content).toBeEnabled()
    await content.pressSequentially('Ten minutes of writing')
    const discussions = page.getByTestId('sidebar-nav-discussions')
    await discussions.click()
    await page.getByRole('button', { name: 'Keep editing', exact: true }).click()
    await expect(content).toHaveValue('Ten minutes of writing')
    await discussions.click()
    await page.getByRole('button', { name: 'Leave', exact: true }).click()
    await expect(page).toHaveURL(/\/discussions$/)
  })
})

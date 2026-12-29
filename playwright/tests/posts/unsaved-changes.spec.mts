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

test('Back from an unsaved review preserves the draft', async ({ page }) => {
  const contributor = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
  await loginAsUser(page, contributor!.id)
  const discussion = '/discussion/019c64e6-f720-7001-a001-000000000001'
  await navigateTo(page, discussion)
  await page.locator('main aside').getByTestId('contribute-cta-aside-item').first().click()
  await expect(page).toHaveURL('/reviews/create')
  const content = page.getByTestId('post-form-content-textarea')
  await expect(content).toBeEnabled()
  await content.pressSequentially('Ten minutes of writing')
  await expect(content).toHaveValue('Ten minutes of writing')
  const length = await page.evaluate(() => history.length)
  await page.goBack()
  await expect(content).toHaveValue('Ten minutes of writing')
  await page.getByRole('button', { name: 'Keep editing', exact: true }).click()
  await expect(page).toHaveURL('/reviews/create')
  await expect(content).toHaveValue('Ten minutes of writing')
  await page.goBack()
  await page.getByRole('button', { name: 'Leave', exact: true }).click()
  await expect(page).toHaveURL(discussion)
  await expect(content).toBeHidden()
  expect(await page.evaluate(() => history.length)).toBe(length)
  await page.goForward()
  await expect(page).toHaveURL('/reviews/create')
  await expect(content).toBeEnabled()
})

test('Forward asks before leaving a review reached by Back', async ({ page }) => {
  const contributor = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
  await loginAsUser(page, contributor!.id)
  await navigateTo(page, '/reviews/create')
  const content = page.getByTestId('post-form-content-textarea')
  await expect(content).toBeEnabled()
  await page.getByTestId('sidebar-nav-discussions').click()
  await expect(page).toHaveURL('/discussions')
  await expect(content).toBeHidden()
  await page.goBack()
  await expect(page).toHaveURL('/reviews/create')
  await expect(content).toBeEnabled()
  await content.pressSequentially('Another draft')
  await page.goForward()
  await expect(page.getByRole('alertdialog')).toBeVisible()
  await expect(page).toHaveURL('/reviews/create')
  await expect(content).toHaveValue('Another draft')
  await page.getByRole('button', { name: 'Leave', exact: true }).click()
  await expect(page).toHaveURL('/discussions')
  await expect(content).toBeHidden()
})

test('two Back presses keep the draft or leave for the last requested page', async ({ page }) => {
  const contributor = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
  await loginAsUser(page, contributor!.id)
  const start = '/discussion/019c64e6-f720-7001-a001-000000000001'
  await navigateTo(page, start)
  await page.getByTestId('sidebar-nav-discussions').click()
  await expect(page).toHaveURL('/discussions')
  await page.locator('main aside').getByTestId('contribute-cta-aside-item').first().click()
  await expect(page).toHaveURL('/reviews/create')
  const content = page.getByTestId('post-form-content-textarea')
  await expect(content).toBeEnabled()
  await content.pressSequentially('Keep this draft')

  async function backTwice() {
    await page.evaluate(() => {
      history.back()
      history.back()
    })
    await expect(page.getByRole('alertdialog')).toBeVisible()
    await expect(page).toHaveURL('/reviews/create')
    await expect(content).toHaveValue('Keep this draft')
  }

  await backTwice()
  await page.getByRole('button', { name: 'Keep editing', exact: true }).click()
  await expect(page).toHaveURL('/reviews/create')
  await expect(content).toHaveValue('Keep this draft')
  await backTwice()
  await page.getByRole('button', { name: 'Leave', exact: true }).click()
  await expect(page).toHaveURL(start)
  await expect(content).toBeHidden()
})

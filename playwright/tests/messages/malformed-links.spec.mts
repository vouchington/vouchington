import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { expect, test } from '../../helpers/test.mts'

test.use({ storageState: AUTH_STATE })

test('malformed conversation link returns 404', async ({ page }) => {
  const response = await page.goto('/messages/not-a-real-id')
  expect(response?.status()).toBe(404)
  await expect(page.getByTestId('status-page-title')).toBeVisible()
})

test('malformed modmail thread link returns 404', async ({ page }) => {
  const response = await page.goto('/messages/modmail/example/not-a-real-id')
  expect(response?.status()).toBe(404)
  await expect(page.getByTestId('status-page-title')).toBeVisible()
})

test('malformed crawler link returns 404', async ({ page }) => {
  const response = await page.goto('/crawler/not-a-real-id')
  expect(response?.status()).toBe(404)
  await expect(page.getByTestId('status-page-title')).toBeVisible()
})

test('malformed copyright notice link returns 404', async ({ page }) => {
  const response = await page.goto('/copyright/notices/not-a-real-id')
  expect(response?.status()).toBe(404)
  await expect(page.getByTestId('status-page-title')).toBeVisible()
})

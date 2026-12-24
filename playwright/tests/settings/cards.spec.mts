import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { insertTestCard } from '../../../backend/test-helpers/entities/cards.mts'
import { randomSuffix } from '@vouchington/playwright'

test.describe('Cards Settings Page', () => {
  test('adds a card in settings, persists across reload, and removes it', async ({ page }) => {
    const user = await withCleanUser(page)
    const cardName = `Playwright Card ${randomSuffix()}`
    await insertTestCard({ name: cardName, createdById: user.id })

    await navigateTo(page, '/my/cards')

    await expect(page.getByTestId('cards-manager')).toBeVisible()
    const input = page.getByTestId('topic-autocomplete-input')
    await expect(input).toBeVisible()
    await expect(input).toBeEnabled()

    const searchResponse = page.waitForResponse(
      r => r.ok() && r.request().method() === 'GET' && r.url().includes('/api/v1/topics'),
    )
    await input.pressSequentially(cardName)
    await searchResponse

    const option = page.getByTestId('topic-autocomplete-item').filter({ hasText: cardName })
    await expect(option).toBeVisible()

    // Selecting an autocomplete item immediately fires POST /api/v1/my/cards.
    const addResponse = page.waitForResponse(
      r =>
        r.status() === 201 &&
        r.request().method() === 'POST' &&
        r.url().includes('/api/v1/my/cards'),
    )
    await option.click()
    await addResponse

    await expect(page.locator('[data-sonner-toast][data-type="success"]')).toContainText(
      'Card added',
    )
    const cardRowName = page.getByTestId('cards-row-name').filter({ hasText: cardName })
    await expect(cardRowName).toBeVisible()

    await reloadPage(page)
    await expect(cardRowName).toBeVisible()

    const removeButton = page.getByTestId('card-row-remove')
    await expect(removeButton).toBeEnabled()
    await removeButton.click()

    const confirmButton = page.getByTestId('card-row-confirm')
    await expect(confirmButton).toBeVisible()
    await expect(confirmButton).toBeEnabled()

    const deleteResponse = page.waitForResponse(
      r =>
        r.status() === 204 &&
        r.request().method() === 'DELETE' &&
        r.url().includes('/api/v1/my/cards/'),
    )
    await confirmButton.click()
    await deleteResponse

    await expect(cardRowName).toHaveCount(0)

    await reloadPage(page)
    await expect(cardRowName).toHaveCount(0)
  })

  test('unauthenticated user is redirected to login', { tag: '@smoke' }, async ({ page }) => {
    await page.context().clearCookies()
    await navigateTo(page, '/my/cards')
    await expect(page).toHaveURL('/login?next=%2Fmy%2Fcards')
  })
})

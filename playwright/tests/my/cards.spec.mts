import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { test, expect } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'

test('keeps an invalid card date draft and saves the corrected closing date', async ({ page }) => {
  await withCleanUser(page)
  await navigateTo(page, '/my/cards')
  await page.getByTestId('topic-autocomplete-input').fill('Chase Sapphire Preferred')
  await page
    .getByTestId('topic-autocomplete-item')
    .filter({ hasText: 'Chase Sapphire Preferred' })
    .click()
  await page.getByTestId('cards-row-edit-button').click()
  const opened = page.getByLabel('Opened on', { exact: true })
  const closed = page.getByLabel('Closed on', { exact: true })
  const save = page.getByTestId('cards-edit-save-button')
  await opened.fill('2025-03-01')
  await closed.fill('2024-03-01')
  await save.click()
  await expect(closed).toBeFocused()
  await expect(closed).toHaveAttribute('min', '2025-03-01')
  await expect(opened).toHaveValue('2025-03-01')
  await expect(closed).toHaveValue('2024-03-01')

  await closed.fill('2025-03-02')
  await save.click()
  await expect(page.getByText('Closed: 2025-03-02')).toBeVisible()
  await reloadPage(page)
  await expect(page.getByText('Opened: 2025-03-01')).toBeVisible()
  await expect(page.getByText('Closed: 2025-03-02')).toBeVisible()
})

test.describe('My Cards', () => {
  test.use({ storageState: AUTH_STATE })

  test.beforeEach(async ({ page }) => {
    await navigateTo(page, '/my/cards')
  })

  test('displays page heading', async ({ page }) => {
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Cards')
  })

  test('displays seeded card', async ({ page }) => {
    await expect(
      page.getByTestId('cards-row-name').filter({ hasText: 'Chase Sapphire Preferred' }).first(),
    ).toBeVisible()
  })

  test('add form is always visible without clicking any button', async ({ page }) => {
    await expect(page.getByTestId('cards-manager')).toBeVisible()
    await expect(page.getByTestId('cards-add-form-heading')).toBeVisible()
  })

  test('shows edit form when clicking edit', async ({ page }) => {
    await page.getByTestId('cards-row-edit-button').first().click()
    await expect(page.getByTestId('cards-edit-save-button')).toBeVisible()
    await expect(page.getByTestId('cards-edit-cancel-button')).toBeVisible()
  })

  test('loads more authorized-user parent choices', async ({ page }) => {
    await page.getByTestId('cards-row-edit-button').first().click()
    const authorizedUser = page.getByRole('checkbox', { name: 'Authorized user', exact: true })
    await authorizedUser.click()
    await expect(authorizedUser).toHaveAttribute('data-state', 'checked')

    const loadMoreParents = page.getByTestId('cards-parent-load-more')
    await expect(loadMoreParents).toBeVisible()
    await loadMoreParents.click()
    await expect(loadMoreParents).toHaveCount(0)
  })

  test('shows remove confirmation controls and the add submit control', async ({ page }) => {
    await expect(page.getByTestId('add-card-form-add')).toBeAttached()
    await page.getByTestId('card-row-remove').first().click()
    await expect(page.getByTestId('card-row-confirm').first()).toBeVisible()
    await expect(page.getByTestId('card-row-cancel').first()).toBeVisible()
  })

  test('can cancel editing a card', async ({ page }) => {
    await page.getByTestId('cards-row-edit-button').first().click()
    await page.getByTestId('cards-edit-cancel-button').click()
    await expect(page.getByTestId('cards-add-form-heading')).toBeVisible()
  })

  test('responsive layout on mobile', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 })
    await navigateTo(page, '/my/cards')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Cards')
    await expect(
      page.getByTestId('cards-row-name').filter({ hasText: 'Chase Sapphire Preferred' }).first(),
    ).toBeVisible()
  })
})

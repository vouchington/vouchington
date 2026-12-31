import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { test, expect } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { randomSuffix } from '@vouchington/playwright'
import { insertTestCard } from '../../../backend/test-helpers/entities/cards.mts'
import { createIndividualCard } from '../../../backend/services/individuals-households/individuals/cards.mts'

test('locks both confirmation controls until the card removal finishes', async ({ page }) => {
  const user = await withCleanUser(page)
  const topicId = await insertTestCard({ createdById: user.id, name: `Travel ${randomSuffix()}` })
  await createIndividualCard(user, user, topicId)
  await navigateTo(page, '/my/cards')
  await page.getByTestId('card-row-remove').click()
  const release = Promise.withResolvers<void>()
  const endpoint = '**/api/v1/my/cards/*'
  await page.route(
    endpoint,
    async route => {
      await release.promise
      await route.continue()
    },
    { times: 1 },
  )
  const removing = page.waitForRequest(endpoint)
  const confirm = page.getByTestId('card-row-confirm')
  try {
    await confirm.click()
    await removing
    await expect(confirm).toBeDisabled()
    await expect(page.getByTestId('card-row-cancel')).toBeDisabled()
  } finally {
    release.resolve()
  }
  await expect(page.getByTestId('cards-row-name')).toHaveCount(0)
  await reloadPage(page)
  await expect(page.getByTestId('cards-row-name')).toHaveCount(0)
})

test('follows keyboard focus when an older removal prompt closes', async ({ page }) => {
  const user = await withCleanUser(page)
  for (const name of ['Travel', 'Groceries']) {
    const topicId = await insertTestCard({
      createdById: user.id,
      name: `${name} ${randomSuffix()}`,
    })
    await createIndividualCard(user, user, topicId)
  }
  await navigateTo(page, '/my/cards')
  const rows = page.getByTestId('cards-manager').getByRole('listitem')
  const travel = rows.filter({ hasText: 'Travel' })
  const groceries = rows.filter({ hasText: 'Groceries' })
  for (const row of [travel, groceries]) {
    const remove = row.getByTestId('card-row-remove')
    await expect(remove).toBeEnabled()
    await remove.press('Enter')
    await expect(row.getByTestId('card-row-confirm')).toBeFocused()
  }
  await travel.getByTestId('card-row-cancel').press('Enter')
  await expect(travel.getByTestId('cards-row-edit-button')).toBeFocused()
  await travel.getByTestId('card-row-remove').press('Enter')
  await groceries.getByTestId('card-row-confirm').press('Enter')
  await expect(groceries).toHaveCount(0)
  await expect(travel.getByTestId('card-row-cancel')).toBeFocused()
})

test('saving one card leaves the next draft editable and both notes persist', async ({ page }) => {
  const user = await withCleanUser(page)
  for (const name of ['Travel', 'Groceries']) {
    const topicId = await insertTestCard({
      createdById: user.id,
      name: `${name} ${randomSuffix()}`,
    })
    await createIndividualCard(user, user, topicId)
  }
  await navigateTo(page, '/my/cards')
  const rows = page.getByTestId('cards-manager').getByRole('listitem')
  const travel = rows.filter({ hasText: 'Travel' })
  const groceries = rows.filter({ hasText: 'Groceries' })
  const note = page.getByLabel('Note', { exact: true })
  const save = page.getByTestId('cards-edit-save-button')
  await travel.getByTestId('cards-row-edit-button').click()
  await note.fill('Flights')
  const release = Promise.withResolvers<void>()
  const endpoint = '**/api/v1/my/cards/*'
  await page.route(
    endpoint,
    async route => {
      await release.promise
      await route.continue()
    },
    { times: 1 },
  )
  const saving = page.waitForRequest(endpoint)
  try {
    await save.click()
    await saving
    await expect(note).toBeDisabled()
    await expect(page.getByTestId('cards-edit-cancel-button')).toBeDisabled()
    await groceries.getByTestId('cards-row-edit-button').click()
    await note.fill('Weekly shop')
  } finally {
    release.resolve()
  }
  await expect(travel).toContainText('Flights')
  await expect(note).toHaveValue('Weekly shop')
  await save.click()
  await expect(groceries.getByTestId('cards-row-edit-button')).toBeVisible()
  await expect(groceries).toContainText('Weekly shop')
  await reloadPage(page)
  await expect(travel).toContainText('Flights')
  await expect(groceries).toContainText('Weekly shop')
})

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

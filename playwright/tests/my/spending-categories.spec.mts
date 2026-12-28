import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { test, expect, type Page } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { randomSuffix, requireTestValue, scrollToLoadMore } from '@vouchington/playwright'
import { loginAsUser } from '../../helpers/auth.mts'
import {
  clearManagerInputWithSelectAll,
  clickFirstManagerControl,
  clickManagerControl,
  assertContainedValue,
  assertManagerControlVisible,
  assertManagerErrorToast,
  assertManagerHeading,
  assertSeededName,
  useIphoneSeViewport,
} from '../../helpers/authenticated-manager-page.mts'
import { createTestUserDirect } from '../../../backend/test-helpers/entities/users-direct.mts'
import {
  insertTestHousehold,
  insertTestHouseholdMembership,
} from '../../../backend/test-helpers/entities/households.mts'
import {
  insertTestHouseholdSpendingEntry,
  insertTestSpendingCategory,
  insertTestSpendingEntry,
} from '../../../backend/test-helpers/entities/spending-categories.mts'

test.describe('My Spending Categories', () => {
  test.use({ storageState: AUTH_STATE })

  test.beforeEach(async ({ page }) => {
    await navigateTo(page, '/my/spending-categories')
  })

  test('displays page heading', async ({ page }) => {
    await assertManagerHeading(page, 'settings-page-header-title', 'Spending Categories')
  })

  test('displays seeded spending category', async ({ page }) => {
    await assertSeededName(page, 'spending-category-name', 'Groceries')
  })

  test('displays amount and frequency', async ({ page }) => {
    await assertContainedValue(page, 'spending-category-amount', 'Monthly')
  })

  test('add form is always visible without clicking any button', async ({ page }) => {
    await assertManagerControlVisible(page, 'spending-categories-manager')
    await assertManagerControlVisible(page, 'spending-categories-add-form-heading')
    await assertManagerControlVisible(page, 'spending-categories-add-amount-label')
    await assertManagerControlVisible(page, 'spending-categories-add-frequency-label')
  })

  test.describe('Empty amount validation', () => {
    test.use({
      allowErrorToasts:
        'The test submits an empty amount on purpose, which shows the "Please enter a valid amount" validation toast',
    })

    test('edit form validates empty amount', async ({ page }) => {
      await clickFirstManagerControl(page, 'spending-category-edit-button')
      await clearManagerInputWithSelectAll(page, 'spending-category-edit-amount-input')
      await clickManagerControl(page, 'spending-category-edit-save-button')
      await assertManagerErrorToast(page, 'Please enter a valid amount')
    })
  })

  test('shows edit cancel, remove confirmation and add submit controls', async ({ page }) => {
    await expect(page.getByTestId('add-category-form-add')).toBeAttached()
    await page.getByTestId('spending-category-edit-button').first().click()
    await expect(page.getByTestId('category-list-cancel')).toBeVisible()
    await page.getByTestId('category-list-cancel').click()
    await page.getByTestId('spending-category-remove-button').first().click()
    await expect(page.getByTestId('category-summary-confirm')).toBeVisible()
    await expect(page.getByTestId('category-summary-cancel')).toBeVisible()
  })

  test('the keyboard focus follows a row into its form and back', async ({ page }) => {
    const edit = page.getByTestId('spending-category-edit-button').first()
    await edit.press('Enter')
    await expect(page.getByTestId('spending-category-edit-amount-input')).toBeFocused()
    await page.getByTestId('category-list-cancel').press('Enter')
    await expect(edit).toBeFocused()
  })

  test('responsive layout on mobile', async ({ page }) => {
    await useIphoneSeViewport(page)
    await navigateTo(page, '/my/spending-categories')
    await assertManagerHeading(page, 'settings-page-header-title', 'Spending Categories')
    await assertSeededName(page, 'spending-category-name', 'Groceries')
  })
})

test.describe('My Spending Categories pagination', () => {
  test('continues the cursor-paginated list with a stable continuation control', async ({
    page,
  }) => {
    const user = requireTestValue(
      await createTestUserDirect({ username: `pw-spending-${randomSuffix()}` }),
      'Expected a test individual',
    )
    const individualId = requireTestValue(user.individual_id, 'Expected a test individual')
    const categoryId = await insertTestSpendingCategory({ createdById: user.id })
    await Promise.all(
      Array.from({ length: 26 }, () =>
        insertTestSpendingEntry({
          individualId,
          spendingCategoryId: categoryId,
        }),
      ),
    )
    const cursors: string[] = []
    await page.route('**/api/v1/my/spending-categories?**', async route => {
      const after = new URL(route.request().url()).searchParams.get('after')
      if (after) cursors.push(after)
      await route.continue()
    })

    await loginAsUser(page, user.id)
    await navigateTo(page, '/my/spending-categories')
    await expect(page.getByTestId('spending-category-name')).toHaveCount(25)
    // Clicking the button would race the load that starts when it scrolls into view.
    await scrollToLoadMore(page, { sentinelTestId: 'paginated-list-continuation' })
    await expect(page.getByTestId('spending-category-name')).toHaveCount(26)
    expect(cursors).toHaveLength(1)
  })
})

test.describe('My Spending Categories household access', () => {
  test('renders shared household entries read-only for members', async ({ page }) => {
    const suffix = randomSuffix()
    const owner = requireTestValue(
      await createTestUserDirect({ username: `pw-spending-owner-${suffix}` }),
      'Expected household spending test users to have individuals',
    )
    const member = requireTestValue(
      await createTestUserDirect({ username: `pw-spending-member-${suffix}` }),
      'Expected household spending test users to have individuals',
    )
    requireTestValue(
      owner.individual_id,
      'Expected household spending test users to have individuals',
    )
    const memberIndividualId = requireTestValue(
      member.individual_id,
      'Expected household spending test users to have individuals',
    )
    const household = await insertTestHousehold(owner.id)
    await insertTestHouseholdMembership({
      householdId: household.id,
      individualId: memberIndividualId,
    })
    const categoryId = await insertTestSpendingCategory({
      createdById: owner.id,
      name: `Shared spending ${suffix}`,
    })
    await insertTestHouseholdSpendingEntry({
      householdId: household.id,
      spendingCategoryId: categoryId,
    })

    await loginAsUser(page, member.id)
    await navigateTo(page, '/my/spending-categories')

    await expect(page.getByTestId('spending-category-read-only')).toBeVisible()
    await expect(page.getByTestId('spending-category-edit-button')).toHaveCount(0)
    await expect(page.getByTestId('spending-category-remove-button')).toHaveCount(0)
  })
})

async function pickCategory(page: Page, name: string): Promise<void> {
  await page.getByTestId('topic-autocomplete-input').fill(name)
  await page.getByTestId('topic-autocomplete-item').filter({ hasText: name }).click()
}

/** Lets the next matching write reach the server, then answers the page with a timeout. */
async function loseNextReply(page: Page, method: 'POST' | 'DELETE', url: string): Promise<void> {
  await page.route(
    url,
    async route => {
      const request = route.request()
      if (request.method() !== method) throw new Error(`Unexpected ${request.method()} request`)
      const response = await route.fetch({
        headers: {
          ...request.headers(),
          origin: new URL(request.url()).origin,
          'sec-fetch-dest': 'empty',
          'sec-fetch-mode': 'cors',
          'sec-fetch-site': 'same-origin',
        },
      })
      if (!response.ok()) throw new Error(`The server refused the ${method}: ${response.status()}`)
      await route.fulfill({ status: 504, json: { code: 'GATEWAY_TIMEOUT' } })
    },
    { times: 1 },
  )
}

/** Waits for a write's reply so a reload cannot overtake it. A removal changes the list first. */
function writeAnswered(page: Page, method: 'PATCH' | 'DELETE') {
  return page.waitForResponse(
    response =>
      response.request().method() === method &&
      response.url().includes('/api/v1/my/spending-categories/'),
  )
}

test.describe('My Spending Categories writes', () => {
  async function openAsNewUser(page: Page): Promise<string> {
    const suffix = randomSuffix()
    const user = await createTestUserDirect({ username: `pw-spending-write-${suffix}` })
    const name = `Rent ${suffix}`
    await insertTestSpendingCategory({ createdById: user.id, name })
    await loginAsUser(page, user.id)
    await navigateTo(page, '/my/spending-categories')
    return name
  }

  test('keeps an added, edited and removed entry after a reload', async ({ page }) => {
    const name = await openAsNewUser(page)
    const names = page.getByTestId('spending-category-name')
    await pickCategory(page, name)
    await page.getByLabel('Amount', { exact: true }).fill('1250.50')
    const note = `Note${'x'.repeat(300)}`
    await page.getByLabel('Note (optional)').fill(note)
    await page.getByTestId('add-category-form-add').click()
    await expect(names).toHaveText([name])

    await reloadPage(page)
    await expect(page.getByTestId('spending-category-amount')).toContainText('1,250.50')
    // An unbroken note must wrap instead of pushing the row's buttons off the page.
    await expect(page.getByText(note)).toBeVisible()
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0)

    await page.getByTestId('spending-category-edit-button').click()
    await page.getByTestId('spending-category-edit-amount-input').fill('99')
    const edited = writeAnswered(page, 'PATCH')
    await page.getByTestId('spending-category-edit-save-button').click()
    expect((await edited).status()).toBe(200)
    // The draft is held, and a reload asks, until the row shows the saved amount.
    await expect(page.getByTestId('spending-category-amount')).toContainText('$99')
    await reloadPage(page)
    await expect(page.getByTestId('spending-category-amount')).toContainText('$99')

    await page.getByTestId('spending-category-remove-button').click()
    const removed = writeAnswered(page, 'DELETE')
    await page.getByTestId('category-summary-confirm').click()
    expect((await removed).ok()).toBe(true)
    await expect(names).toHaveCount(0)
    await reloadPage(page)
    await expect(page.getByTestId('add-category-form-add')).toBeAttached()
    await expect(names).toHaveCount(0)
  })

  test.describe('when the reply is lost', () => {
    test.use({
      allowErrorToasts:
        'The test loses the reply to a write on purpose, which shows a failure toast',
      expectedServerErrors: [
        { pattern: /\/my\/spending-categories/, reason: 'The test answers the write with a 504' },
      ],
    })

    test('adding and removing again changes the list once', async ({ page }) => {
      const name = await openAsNewUser(page)
      const names = page.getByTestId('spending-category-name')
      const add = page.getByTestId('add-category-form-add')
      await loseNextReply(page, 'POST', '**/api/v1/my/spending-categories')
      await pickCategory(page, name)
      await page.getByLabel('Amount', { exact: true }).fill('5')
      await add.click()
      await expect(page.getByText(/Failed to add/)).toBeVisible()
      await add.click()
      await expect(names).toHaveText([name])
      await reloadPage(page)
      await expect(names).toHaveText([name])

      await loseNextReply(page, 'DELETE', '**/api/v1/my/spending-categories/*')
      await page.getByTestId('spending-category-remove-button').click()
      await page.getByTestId('category-summary-confirm').click()
      await expect(page.getByText(/Failed to remove/)).toBeVisible()
      await page.getByTestId('spending-category-remove-button').click()
      const removedAgain = writeAnswered(page, 'DELETE')
      await page.getByTestId('category-summary-confirm').click()
      expect((await removedAgain).status()).toBe(404)
      await expect(names).toHaveCount(0)
      await reloadPage(page)
      await expect(add).toBeAttached()
      await expect(names).toHaveCount(0)
    })
  })
})

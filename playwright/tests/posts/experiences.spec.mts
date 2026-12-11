import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'

import {
  CONTRIBUTING_USER_AGE_MS,
  createTestUserWithAge,
} from '../../../backend/test-helpers/index.mts'

let contributorId: string

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  const contributor = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
  if (!contributor) throw new Error('Failed to create experience contributor')
  contributorId = contributor.id
})

test.describe('Experiences Page', () => {
  test('should display experiences list page', async ({ page }) => {
    await loginAsUser(page, contributorId)
    await navigateTo(page, '/experiences')

    await expect(page.getByTestId('post-type-title-dropdown-trigger')).toContainText('Experiences')
    await expect(page.getByTestId('list-filters-search-input')).toBeVisible()
  })
})

test.describe('Create Experience Page', () => {
  test('redirects to login when not authenticated', async ({ page }) => {
    await page.context().clearCookies()
    await navigateTo(page, '/experiences/create')
    // Should redirect to login
    await page.waitForURL(/\/login/)
    expect(page.url()).toContain('/login')
  })

  test('shows create form for authenticated user', async ({ page }) => {
    await loginAsUser(page, contributorId)
    await navigateTo(page, '/experiences/create')

    await expect(page.getByTestId('new-experience-heading')).toBeVisible()

    // The form should contain ExperienceFields with vertical selector
    await expect(page.getByTestId('experience-template-key-label')).toBeVisible()
  })

  test('shows bank account fields when bank account vertical selected', async ({ page }) => {
    await loginAsUser(page, contributorId)
    await navigateTo(page, '/experiences/create')

    // Select bank account vertical
    await page.getByTestId('experience-template-key-trigger').press(' ')
    await page.getByTestId('experience-template-key-option-bank-account').click()

    // Bank account specific fields should appear
    await expect(page.getByTestId('bank-account-topic-label')).toBeVisible()
    await expect(page.getByTestId('bank-account-result-label')).toBeVisible()
    await expect(page.getByTestId('bank-account-type-label')).toBeVisible()
  })

  test('hides credit-card-only profile fields when switching to bank account', async ({ page }) => {
    await loginAsUser(page, contributorId)
    await navigateTo(page, '/experiences/create')

    // Select credit card — profile section should show CC-only fields
    await page.getByTestId('experience-template-key-trigger').press(' ')
    await page.getByTestId('experience-template-key-option-credit-card').click()
    await expect(page.getByTestId('experience-credit-score-label')).toBeVisible()
    await expect(page.getByTestId('credit-card-profile-inquiries-label')).toBeVisible()

    // Switch to bank account — credit card-only profile fields should disappear
    await page.getByTestId('experience-template-key-trigger').press(' ')
    await page.getByTestId('experience-template-key-option-bank-account').click()
    await expect(page.getByTestId('credit-card-profile-inquiries-label')).toBeHidden()
    await expect(page.getByTestId('bank-account-type-label')).toBeVisible()
  })

  test('shows Your Profile section with profile fields for credit card vertical', async ({
    page,
  }) => {
    await loginAsUser(page, contributorId)
    await navigateTo(page, '/experiences/create')

    await page.getByTestId('experience-template-key-trigger').press(' ')
    await page.getByTestId('experience-template-key-option-credit-card').click()

    // Profile section legend should be visible
    await expect(page.getByTestId('experience-profile-legend')).toBeVisible()

    // Profile fields
    await expect(page.getByTestId('experience-credit-score-label')).toBeVisible()
    const incomeMinimum = page.getByTestId('experience-income-minimum-field').getByRole('textbox')
    const incomeMaximum = page.getByTestId('experience-income-maximum-field').getByRole('textbox')
    await expect(incomeMinimum).toBeVisible()
    await expect(incomeMinimum).toHaveAttribute('inputmode', 'decimal')
    await expect(incomeMaximum).toBeVisible()
    await expect(incomeMaximum).toHaveAttribute('inputmode', 'decimal')
    await expect(incomeMaximum).toBeDisabled()
    await expect(page.getByTestId('credit-card-profile-inquiries-label')).toBeVisible()
    await expect(page.getByTestId('credit-card-profile-cards-24m-label')).toBeVisible()
    const totalCreditLimit = page
      .getByTestId('credit-card-profile-total-limit-field')
      .getByRole('textbox')
    await expect(totalCreditLimit).toBeVisible()
    await expect(totalCreditLimit).toHaveAttribute('type', 'text')
    await expect(totalCreditLimit).toHaveAttribute('inputmode', 'decimal')
    await expect(page.getByTestId('credit-card-profile-years-label')).toBeVisible()

    // Experience section: card, result should be present
    await expect(page.getByTestId('credit-card-topic-label')).toBeVisible()
    await expect(page.getByTestId('credit-card-result-label')).toBeVisible()
  })

  test('"Save changes to my profile" checkbox is unchecked by default', async ({ page }) => {
    await loginAsUser(page, contributorId)
    await navigateTo(page, '/experiences/create')

    await page.getByTestId('experience-template-key-trigger').press(' ')
    await page.getByTestId('experience-template-key-option-credit-card').click()

    const saveCheckbox = page.getByTestId('experience-save-to-profile-checkbox')
    await expect(saveCheckbox).toBeVisible()
    await expect(saveCheckbox).not.toBeChecked()
  })
})

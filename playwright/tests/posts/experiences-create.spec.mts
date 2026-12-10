import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'

import {
  CONTRIBUTING_USER_AGE_MS,
  createTestUserWithAge,
} from '../../../backend/test-helpers/index.mts'

// Chase Sapphire Preferred — seeded card topic always available in the autocomplete
const SEEDED_CARD_SEARCH = 'Chase'

let contributorId = ''

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  const user = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
  if (!user) throw new Error('Failed to create experience contributor')
  contributorId = user.id
})

test.describe('Experience create — credit card submit', () => {
  test('an aged contributor can submit a credit card experience and add a follow-up from its detail page', async ({
    page,
  }) => {
    await loginAsUser(page, contributorId)
    await page.setViewportSize({ width: 390, height: 844 })
    await navigateTo(page, '/experiences/create')

    const topicInput = page.getByRole('combobox', { name: 'Primary topic', exact: true })
    await topicInput.pressSequentially(SEEDED_CARD_SEARCH)
    await page
      .getByTestId('topic-autocomplete-item')
      .filter({ hasText: 'Chase Sapphire Preferred' })
      .first()
      .click()
    await page.getByLabel('Attempt').selectOption('apply')
    await page.getByLabel('Outcome', { exact: true }).selectOption('approved')
    await page.getByLabel('Date', { exact: true }).fill('2026-11-08')
    await page.getByTestId('post-form-title-input').fill('My card application')

    // Content is required by the form validator (markdown must be non-empty)
    await page
      .getByTestId('post-form-content-textarea')
      .pressSequentially('Applied for this card and was approved.')

    // Wait for Turnstile stub token — navigateTo installs the stub automatically
    await expect(page.getByTestId('turnstile-container')).toBeVisible()
    await expect(page.getByTestId('post-form-submit')).toBeEnabled()
    await page.getByTestId('post-form-submit').click()

    // Redirect to the new experience detail page
    await expect(page).toHaveURL(/\/experience\//)
    await expect(page.getByTestId('post-detail-heading')).toBeVisible()

    await page.getByTestId('experience-add-follow-up').click()
    await expect(page).toHaveURL(/\/experiences\/create\?follow_up_to=/)
    await expect(page.getByRole('heading', { name: 'Add a follow-up' })).toBeVisible()
    await expect(page.getByRole('main')).toHaveCount(1)
    await topicInput.pressSequentially(SEEDED_CARD_SEARCH)
    await page
      .getByTestId('topic-autocomplete-item')
      .filter({ hasText: 'Chase Sapphire Preferred' })
      .first()
      .click()
    await page.getByLabel('Attempt').selectOption('apply')
    await page.getByLabel('Outcome', { exact: true }).selectOption('approved')
    await page.getByLabel('Date', { exact: true }).fill('2026-11-09')
    await page
      .getByTestId('post-form-content-textarea')
      .fill('I received more details the next day.')
    await expect(page.getByTestId('post-form-submit')).toBeEnabled()
    await page.getByTestId('post-form-submit').click()

    await expect(page).toHaveURL(/\/experience\//)
    await expect(
      page
        .getByRole('region', { name: 'Earlier experiences' })
        .getByRole('link', { name: 'My card application' }),
    ).toBeVisible()
  })
})

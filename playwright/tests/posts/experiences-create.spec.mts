import { randomUUID } from 'node:crypto'
import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'

import {
  CONTRIBUTING_USER_AGE_MS,
  createTestUserWithAge,
} from '../../../backend/test-helpers/index.mts'
import { insertTestExperience } from '../../../backend/test-helpers/entities/experiences.mts'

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
  test('an aged contributor can submit a credit card experience', async ({ page }) => {
    await loginAsUser(page, contributorId)
    await page.setViewportSize({ width: 390, height: 844 })
    await navigateTo(page, '/experiences/create')

    const topicInput = page.getByRole('combobox', { name: 'Primary topic', exact: true })
    await expect(topicInput).toHaveAttribute('aria-expanded', 'false')
    await topicInput.pressSequentially(SEEDED_CARD_SEARCH)
    const topicOption = page
      .getByTestId('topic-autocomplete-item')
      .filter({ hasText: 'Chase Sapphire Preferred' })
      .first()
    await expect(topicOption).toBeVisible()
    await expect(topicInput).toHaveAttribute('aria-expanded', 'true')
    await expect(topicInput).toHaveAttribute('aria-controls', /.+/)
    await expect(topicInput).toHaveAttribute('aria-activedescendant', /.+/)
    await topicOption.click()
    await expect(topicInput).toHaveAttribute('aria-expanded', 'false')
    await page.getByLabel('Attempt').selectOption('apply')
    await page.getByLabel('Outcome', { exact: true }).selectOption('approved')
    await page.getByLabel('Date', { exact: true }).fill('2026-11-08')
    await page.getByTestId('post-form-title-input').pressSequentially('My card application')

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
  })

  test('an aged contributor can add a follow-up to an earlier credit card experience', async ({
    page,
  }) => {
    const author = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const anchorId = await insertTestExperience({
      title: 'My earlier card application',
      slug: `earlier-card-application-${randomUUID()}`,
      createdById: author.id,
      subjectIndividualId: author.individual_id,
      createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
      result: 'approved',
    })
    await loginAsUser(page, author.id)
    await page.setViewportSize({ width: 390, height: 844 })
    await navigateTo(page, `/experience/${anchorId}`)
    await page.getByTestId('experience-add-follow-up').click()
    await expect(page).toHaveURL(/\/experiences\/create\?follow_up_to=/)
    await expect(page.getByRole('heading', { name: 'Add a follow-up' })).toBeVisible()
    await expect(page.getByRole('main')).toHaveCount(1)
    const topicInput = page.getByRole('combobox', { name: 'Primary topic', exact: true })
    await expect(topicInput).toBeEnabled()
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
      .pressSequentially('I received more details the next day.')
    await expect(page.getByTestId('post-form-submit')).toBeEnabled()
    await page.getByTestId('post-form-submit').click()

    await expect(page).toHaveURL(/\/experience\//)
    await expect(
      page
        .getByRole('region', { name: 'Earlier experiences' })
        .getByRole('link', { name: 'My earlier card application' }),
    ).toBeVisible()
  })
})

import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import {
  createTestUserWithAge,
  CONTRIBUTING_USER_AGE_MS,
  insertTestBankAccount,
} from '../../../backend/test-helpers/index.mts'

const SEEDED_ADMIN_ID = '019f0000-0000-7000-8000-000000000000'

let contributorId: string
let bankTopicName: string

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  const suffix = randomSuffix()
  bankTopicName = `Test Bank ${suffix}`
  const contributor = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
  if (!contributor) throw new Error('Failed to create contributor')
  contributorId = contributor.id
  await insertTestBankAccount({ createdById: SEEDED_ADMIN_ID, name: bankTopicName })
})

test.describe('Experience Create — submit redirects to post detail', () => {
  test('submitting a bank account experience redirects to /experience/:slug', async ({ page }) => {
    await loginAsUser(page, contributorId)
    await navigateTo(page, '/experiences/create')

    const suffix = randomSuffix()

    await page.getByRole('combobox', { name: 'Primary topic', exact: true }).fill(bankTopicName)
    await page.getByTestId('topic-autocomplete-item').filter({ hasText: bankTopicName }).click()

    await page.getByLabel('Attempt').selectOption('apply')
    await page.getByLabel('Outcome', { exact: true }).selectOption('approved')
    await page.getByLabel('Date', { exact: true }).fill('2026-11-08')
    await page.getByLabel('Bonus requirements').fill('Three monthly deposits')

    await page.getByTestId('post-form-title-input').fill(`Test Experience ${suffix}`)
    await page
      .getByTestId('post-form-content-textarea')
      .pressSequentially('Test experience content.')

    await expect(page.getByTestId('post-form-submit')).toBeEnabled()
    await page.getByTestId('post-form-submit').click()

    await expect(page).toHaveURL(/\/experience\/[^/]+$/)
    const detail = page.getByTestId('experience-row')
    await expect(detail.filter({ hasText: 'Outcome' })).toContainText('Approved')
    await expect(detail.filter({ hasText: 'Date' })).toContainText('November 8, 2026')
    await expect(detail.filter({ hasText: 'Bonus requirements' })).toContainText(
      'Three monthly deposits',
    )
  })
})

import { randomSuffix, requireTestValue } from '@vouchington/playwright'
import type { Page } from '@playwright/test'
import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import {
  createTestUserWithAge,
  CONTRIBUTING_USER_AGE_MS,
} from '../../../backend/test-helpers/index.mts'

const REVIEW =
  'The lounge was quiet in the morning and the staff were kind to us. ' +
  'Breakfast was fresh, the coffee was good and there were plenty of seats. ' +
  'We would happily visit again before our next flight home.'

function topicOption(page: Page, name: string) {
  return page.getByTestId('topic-autocomplete-item').filter({ hasText: name })
}

test.describe('Review topic retyped after choosing one', () => {
  test.use({ allowErrorToasts: 'Posts a review whose retyped topic was never chosen' })

  test('is not posted about the topic chosen first', async ({ page }) => {
    const suffix = randomSuffix()
    const first = `Harbor Lounge ${suffix}`
    const second = `Garden Lounge ${suffix}`
    await insertTestTopic(first, `harbor-lounge-${suffix}`)
    await insertTestTopic(second, `garden-lounge-${suffix}`)
    const author = requireTestValue(
      await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
      'Expected a review author',
    )
    await loginAsUser(page, author.id)
    await navigateTo(page, '/reviews/create')

    await page.getByTestId('post-form-title-input').fill(`A calm stop ${suffix}`)
    await page.getByTestId('post-form-content-textarea').fill(REVIEW)
    const topicInput = page.getByTestId('topic-autocomplete-input')
    await topicInput.fill(first)
    await topicOption(page, first).click()
    await page.getByTestId('star-rating-5').click()

    await topicInput.fill(second)
    await expect(topicOption(page, second)).toBeVisible()
    await topicInput.press('Escape')
    await page.getByTestId('post-form-submit').click()
    await expect(page.getByText('A topic is required for each review entry')).toBeVisible()

    await topicInput.fill(`${second} `)
    await topicOption(page, second).click()
    await page.getByTestId('post-form-submit').click()
    await expect(page).toHaveURL(/\/review\//)
    await expect(page.getByRole('main')).toContainText(second)
    await expect(page.getByRole('main')).not.toContainText(first)
  })
})

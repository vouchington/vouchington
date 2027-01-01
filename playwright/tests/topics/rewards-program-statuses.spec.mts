import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { randomSuffix } from '@vouchington/playwright'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'

test.describe('Rewards Program Statuses Page', () => {
  let topicName: string
  let topicSlug: string

  test.beforeAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    const suffix = randomSuffix()
    topicName = `PW Rewards Status ${suffix}`
    topicSlug = `pw-rewards-status-${suffix}`
    await insertTestTopic(topicName, topicSlug, 'rewards_program_status')
  })

  test('searches rewards program statuses, sorts results, and opens detail page', async ({
    page,
  }) => {
    await navigateTo(page, '/rewards-program-statuses')

    await expect(page.getByRole('heading', { level: 1 })).toContainText('Statuses')
    const searchInput = page.getByTestId('list-filters-search-input')
    await expect(searchInput).toBeVisible()
    await expect(searchInput).toBeEnabled()

    await searchInput.fill(topicName)
    await searchInput.press('Enter')

    await expect(page).toHaveURL(url => url.searchParams.get('q') === topicName)

    await page.getByTestId('list-filters-sort-trigger').press(' ')
    await page.getByTestId('list-filters-sort-option-new').click()
    await page.getByTestId('list-filters-search-submit').click()
    await expect(page).toHaveURL(url => url.searchParams.get('sort') === 'new')

    const card = page.getByTestId('topic-card').filter({ hasText: topicName })
    await expect(card).toBeVisible()

    await card.getByRole('link', { name: topicName, exact: true }).click()

    await expect(page).toHaveURL(`/rewards-program-status/${topicSlug}/posts`)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(topicName)
  })
})

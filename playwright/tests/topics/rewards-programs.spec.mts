import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { navigateTo, randomSuffix, waitForBelowFoldHydration } from 'vouchington-tooling/playwright'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'

test.describe('Rewards Programs Page', () => {
  let topicName: string
  let topicSlug: string

  test.beforeAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    const suffix = randomSuffix()
    topicName = `PW Rewards Program ${suffix}`
    topicSlug = `pw-rewards-program-${suffix}`
    await insertTestTopic(topicName, topicSlug, 'rewards_program')
  })

  test('searches rewards programs and opens topic detail page', async ({ page }) => {
    await navigateTo(page, '/rewards-programs')
    await waitForBelowFoldHydration(page)

    await expect(page.getByRole('heading', { level: 1 })).toContainText('Rewards Programs')
    const searchInput = page.getByTestId('list-filters-search-input')
    await expect(searchInput).toBeVisible()
    await expect(searchInput).toBeEnabled()

    await searchInput.fill(topicName)
    await searchInput.press('Enter')

    await expect(page).toHaveURL(url => url.searchParams.get('q') === topicName)
    const card = page.getByTestId('topic-card').filter({ hasText: topicName })
    await expect(card).toBeVisible()

    await card.getByRole('link', { name: topicName, exact: true }).click()

    await expect(page).toHaveURL(`/rewards-program/${topicSlug}/posts`)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(topicName)
  })
})

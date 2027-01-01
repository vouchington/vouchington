import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { randomSuffix } from '@vouchington/playwright'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'

test.describe('Topics Browse Page', () => {
  let topicName: string

  test.beforeAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    const suffix = randomSuffix()
    topicName = `PW Browse Topic ${suffix}`
    await insertTestTopic(topicName, `pw-browse-topic-${suffix}`)
  })

  test('searches /topics, switches sort, clears search, and opens a topic detail page', async ({
    page,
  }) => {
    await navigateTo(page, '/topics')

    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.getByTestId('topic-card').first()).toBeVisible()

    const searchInput = page.getByTestId('list-filters-search-input')
    await expect(searchInput).toBeEnabled()
    await searchInput.fill(topicName)
    await searchInput.press('Enter')

    await expect(page).toHaveURL(url => url.searchParams.get('q') === topicName)
    await expect(page).toHaveURL(url => url.searchParams.get('sort') === 'relevance')

    const card = page.getByTestId('topic-card').filter({ hasText: topicName })
    await expect(card).toBeVisible()

    await page.getByTestId('list-filters-sort-trigger').press(' ')
    await page.getByTestId('list-filters-sort-option-new').click()
    await page.getByTestId('list-filters-search-submit').click()
    await expect(page).toHaveURL(url => url.searchParams.get('sort') === 'new')

    await page.getByTestId('search-input-clear').click()
    await expect(searchInput).toHaveValue('')
    await searchInput.press('Enter')
    await expect.poll(() => new URL(page.url()).searchParams.get('q')).toBeNull()

    await searchInput.fill(topicName)
    await searchInput.press('Enter')
    await expect(card).toBeVisible()

    await card.getByRole('link', { name: topicName, exact: true }).click()

    await expect(page).toHaveURL(/\/topic\/.+\/posts$/)
    await expect(page.getByTestId('topic-detail-header')).toBeVisible()
    await expect(page.getByRole('heading', { level: 1 })).toContainText(topicName)
  })
})

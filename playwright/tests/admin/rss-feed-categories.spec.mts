import { navigateTo, waitForBelowFoldHydration, reloadPage } from '../../helpers/hydration.mts'
import { createHash } from 'node:crypto'
import { test, expect, type Page } from '../../helpers/test.mts'
import { ADMIN_AUTH_STATE } from '../../helpers/auth-state.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { apiRequest } from '../../helpers/api-request.mts'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import { insertTestRssFeed } from '../../helpers/insert-test-rss-feed.mts'
import { insertTestUrl } from '../../../backend/test-helpers/entities/urls.mts'
import {
  insertTestRssFeedItem,
  insertUnmappedRssFeedItemCategory,
} from '../../../backend/test-helpers/entities/rss-feed-items.mts'
import { deleteUnmappedRssFeedItemCategory } from '../../../backend/test-helpers/entities/rss-feed-item-unmapped-category-counts.mts'
import { openRadixDropdown, randomSuffix } from 'vouchington-tooling/playwright'

const STATUS_OPTION_TEST_IDS = {
  Pending: 'rss-category-status-pending',
  Rejected: 'rss-category-status-rejected',
  All: 'rss-category-status-all',
} as const

async function selectCategoryStatus(
  page: Page,
  label: keyof typeof STATUS_OPTION_TEST_IDS,
): Promise<void> {
  await waitForBelowFoldHydration(page)
  const statusFilter = page.getByTestId('rss-category-status-filter')
  await expect(statusFilter).toBeVisible()
  await openRadixDropdown(statusFilter)
  const option = page.getByTestId(STATUS_OPTION_TEST_IDS[label])
  await expect(option).toBeAttached()
  await option.click()
}

async function seedPendingCategory(categoryText: string, suffix: string): Promise<string[]> {
  const topic = await insertTestTopic(
    `RSS Cat Source ${suffix}`,
    `rss-cat-source-${suffix}`,
    'rss_feed',
  )
  const feed = await insertTestRssFeed(topic.id, `rss-cat-${suffix}`)

  return Promise.all(
    Array.from({ length: 6 }, async (_, index) => {
      const urlId = await insertTestUrl({
        url: `https://${feed.hostname}/item-${index}`,
        hostnameId: feed.hostnameId,
      })
      const itemId = await insertTestRssFeedItem({
        rssFeedId: feed.id,
        urlId,
        guid: `rss-cat-${suffix}-${index}`,
        itemData: { title: `RSS Cat Item ${suffix} ${index}` },
        contentSha256: createHash('sha256').update(`rss-cat-${suffix}-${index}`).digest(),
      })
      await insertUnmappedRssFeedItemCategory(itemId, categoryText)
      return itemId
    }),
  )
}

test.describe('Admin RSS Feed Categories', () => {
  test.use({ storageState: ADMIN_AUTH_STATE })

  const seededCategories: Array<{ categoryText: string; itemIds: string[] }> = []

  test.afterEach(async () => {
    await Promise.all(
      seededCategories
        .splice(0)
        .flatMap(({ categoryText, itemIds }) =>
          itemIds.map(itemId => deleteUnmappedRssFeedItemCategory(itemId, categoryText)),
        ),
    )
  })

  test('admin rejects and restores an RSS feed category across status filters', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    const cat = `pw-reject-${suffix}`
    const itemIds = await seedPendingCategory(cat, suffix)
    seededCategories.push({ categoryText: cat, itemIds })

    await navigateTo(page, '/rss-feed-categories')
    await expect(page.getByTestId('admin-page-header-title')).toHaveText('RSS Feed Categories')
    await expect(page.getByTestId(`rss-category-row-${cat}`)).toBeVisible()
    await expect(page.getByTestId('rss-categories-empty')).toHaveCount(0)
    await waitForBelowFoldHydration(page)

    await page.getByTestId(`category-reject-${cat}`).click()
    await expect(
      page.locator('[data-sonner-toast]').filter({ hasText: 'Category rejected' }),
    ).toBeVisible()
    await expect(page.getByTestId(`rss-category-row-${cat}`)).toHaveCount(0)

    await selectCategoryStatus(page, 'Rejected')
    await expect(page).toHaveURL('/rss-feed-categories?status=rejected')
    await expect(page.getByTestId(`rss-category-row-${cat}`)).toBeVisible()
    await expect(page.getByTestId(`category-unreject-${cat}`)).toBeVisible()

    await page.getByTestId(`category-unreject-${cat}`).click()
    await expect(
      page.locator('[data-sonner-toast]').filter({ hasText: 'Category restored' }),
    ).toBeVisible()
    await expect(page.getByTestId(`rss-category-row-${cat}`)).toHaveCount(0)

    await selectCategoryStatus(page, 'All')
    await expect(page).toHaveURL('/rss-feed-categories?status=all')
    await expect(page.getByTestId(`rss-category-row-${cat}`)).toBeVisible()
    await expect(page.getByTestId('rss-categories-empty')).toHaveCount(0)

    await selectCategoryStatus(page, 'Pending')
    await expect(page).toHaveURL('/rss-feed-categories')
    await expect(page.getByTestId(`rss-category-row-${cat}`)).toBeVisible()
  })

  test('admin assigns an RSS feed category to a topic and persists across reload', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    const cat = `pw-assign-${suffix}`
    const topicName = `RSS Assign ${suffix}`
    const topicSlug = `rss-assign-${suffix}`
    const itemIds = await seedPendingCategory(cat, suffix)
    seededCategories.push({ categoryText: cat, itemIds })
    await insertTestTopic(topicName, topicSlug)

    await navigateTo(page, '/rss-feed-categories')
    await expect(page.getByTestId(`rss-category-row-${cat}`)).toBeVisible()
    await waitForBelowFoldHydration(page)

    const actions = page.getByTestId(`category-row-actions-${cat}`)
    await actions.getByTestId('topic-autocomplete-input').fill(topicName)

    const option = page.getByTestId('topic-autocomplete-item').filter({ hasText: topicName })
    await expect(option).toBeVisible()

    const assignResponse = page.waitForResponse(
      res =>
        res.url().includes('/api/v1/rss-feed-categories/assignments') &&
        res.request().method() === 'POST',
    )
    await option.click()
    expect((await assignResponse).status()).toBe(200)

    await expect(
      page.locator('[data-sonner-toast]').filter({ hasText: /Assigned: 6 item/ }),
    ).toBeVisible()
    await expect(page.getByTestId(`rss-category-row-${cat}`)).toHaveCount(0)

    await reloadPage(page)
    await expect(page.getByTestId('admin-page-header-title')).toBeVisible()
    await expect(page.getByTestId(`rss-category-row-${cat}`)).toHaveCount(0)
  })

  test('admin follows Create topic link from an RSS feed category with prefilled fields', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    const cat = `pw-create-${suffix}`
    const itemIds = await seedPendingCategory(cat, suffix)
    seededCategories.push({ categoryText: cat, itemIds })

    await navigateTo(page, '/rss-feed-categories')
    await expect(page.getByTestId(`rss-category-row-${cat}`)).toBeVisible()

    await page.getByTestId(`category-create-topic-${cat}`).click()
    await expect(page).toHaveURL(/\/topics\/create\?name=.*slug=/)

    const expectedName = `Pw Create ${suffix.charAt(0).toUpperCase()}${suffix.slice(1)}`
    await expect(page.getByTestId('create-topic-heading')).toBeVisible()
    await expect(page.getByTestId('create-topic-name-input')).toHaveValue(expectedName)
    await expect(page.getByTestId('create-topic-slug-input')).toHaveValue(cat)
  })
})

test.describe('RSS Feed Categories Access Control', () => {
  test(
    'non-admin is redirected from /rss-feed-categories and refused on rejection API',
    { tag: '@smoke' },
    async ({ page }) => {
      await withCleanUser(page)
      await navigateTo(page, '/rss-feed-categories')
      await expect(page).toHaveURL('/feed/news')

      const res = await apiRequest(page, 'POST', '/api/v1/rss-feed-categories/rejections', {
        category_text: 'pw-unauth',
      })
      expect(res.status()).toBe(403)
    },
  )
})

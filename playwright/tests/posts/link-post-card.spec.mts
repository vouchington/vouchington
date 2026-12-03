import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import { selectNewSort } from '../../helpers/list-filters.mts'
import { insertTestLinkPostWithCrawl } from '../../../backend/test-helpers/entities/link-posts.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { PLAYWRIGHT_PODCAST_COVER_URL } from '../../../lambdas/test-helpers/playwright-image-urls.mts'

const TEST_USER_ID = '019f0000-0000-7000-8000-000000000000'

test.describe('Link post card', () => {
  test.use({ storageState: AUTH_STATE })

  test('link post with thumbnail shows article embed card in post list and opens detail', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    const title = `Link Card ${suffix}`
    const crawlTitle = `Test Article with Thumbnail ${suffix}`
    const { slug } = await insertTestLinkPostWithCrawl({
      createdById: TEST_USER_ID,
      title,
      crawlTitle,
      thumbnailUrl: PLAYWRIGHT_PODCAST_COVER_URL,
    })

    await navigateTo(page, '/posts')
    await selectNewSort(page)

    const searchInput = page.getByTestId('list-filters-search-input')
    await expect(searchInput).toBeVisible()
    await searchInput.fill(suffix)
    await page.getByTestId('list-filters-search-submit').click()

    await expect(page).toHaveURL(url => url.searchParams.get('q') === suffix)

    const card = page.getByTestId('post-card-root').and(page.locator(`[data-post-slug="${slug}"]`))
    await expect(card).toBeVisible()
    await expect(card.getByTestId('link-post-article-embed-card')).toBeVisible()

    await card.getByTestId('post-card-title-link').click()

    await expect(page).toHaveURL(`/link/${slug}`)
    await expect(page.getByTestId('post-detail-heading')).toContainText(title)
    await expect(page.getByTestId('link-post-article-embed-detail')).toBeVisible()
  })
})

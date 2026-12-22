import { navigateTo, waitForBelowFoldHydration } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { selectNewSort } from '../../helpers/list-filters.mts'
import {
  forceMainScrollableBeforeHydration,
  scrollToLoadMore,
} from 'vouchington-tooling/playwright'

test.describe('Post search and pagination', () => {
  test.use({ storageState: AUTH_STATE })

  test.describe('search', () => {
    test('search on /articles keeps post type in URL', async ({ page }) => {
      await navigateTo(page, '/articles')

      const searchInput = page.getByTestId('list-filters-search-input')
      await searchInput.pressSequentially('credit')
      await searchInput.press('Enter')

      await expect(page).toHaveURL(/\/articles\?/)
      await expect(page).toHaveURL(/q=credit/)
    })

    test('clearing search removes q from URL', async ({ page }) => {
      await navigateTo(page, '/posts')
      await page.waitForLoadState('load')
      await waitForBelowFoldHydration(page)

      const searchInput = page.getByTestId('list-filters-search-input')
      await searchInput.pressSequentially('test')
      await searchInput.press('Enter')
      await expect(page).toHaveURL(
        url => url.searchParams.get('q') === 'test' && url.searchParams.get('sort') === 'relevance',
      )

      await searchInput.clear()
      await searchInput.press('Enter')

      await expect(page).not.toHaveURL(/q=/)
    })
  })

  test.describe('infinite scroll', () => {
    test('shows a mobile-sized load-more control when more results are available', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 375, height: 667 })
      await navigateTo(page, '/posts')
      await selectNewSort(page)

      await expect(page.getByTestId('post-card-root').first()).toBeVisible()
      await expect(page.getByTestId('infinite-scroll-sentinel')).toBeVisible()
      await expect(page.getByTestId('paginated-list-continuation')).toBeVisible()
      const button = page.getByTestId('paginated-list-footer-load-more')
      await expect(button).toBeVisible()
      const box = await button.boundingBox()
      expect(box).not.toBeNull()
      expect(box!.width).toBeGreaterThanOrEqual(44)
      expect(box!.height).toBeGreaterThanOrEqual(44)
    })

    test('Back, Forward, Back restores the loaded posts and the opened card’s position', async ({
      page,
    }) => {
      // Force the page taller than the viewport before hydration so InfiniteScroll's
      // short-page escape hatch cannot auto-load the next page on its own — this test
      // must exercise the scroll-gated path, not the escape hatch.
      await forceMainScrollableBeforeHydration(page)
      await navigateTo(page, '/posts')
      await selectNewSort(page)

      const cards = page.getByTestId('post-card-root')
      await expect(cards.first()).toBeVisible()
      const initialCards = await cards.count()
      expect(initialCards).toBeGreaterThan(0)

      const nextPageResponse = page.waitForResponse(
        response =>
          response.url().includes('/api/v1/posts') &&
          response.status() === 200 &&
          new URL(response.url()).searchParams.has('after'),
      )

      // Traversing every card a viewport at a time can consume the response
      // deadline before the sentinel intersects. Leave the last few cards for
      // the real wheel gestures, with the wait armed before either movement.
      await cards.nth(Math.max(0, initialCards - 4)).scrollIntoViewIfNeeded()
      await scrollToLoadMore(page)
      await nextPageResponse
      const card = cards.nth(initialCards)
      await expect(card).toBeVisible()
      const title = card.getByTestId('post-card-title-link')
      await title.scrollIntoViewIfNeeded()
      const href = await title.getAttribute('href')
      const listUrl = page.url()
      const top = await card.evaluate(element => element.getBoundingClientRect().top)
      const count = await cards.count()
      await title.click()
      await expect(page).toHaveURL(new URL(href!, listUrl).href)
      const goBackAndExpectRestoredList = async () => {
        await page.goBack()
        await expect(page).toHaveURL(listUrl)
        await expect(cards).toHaveCount(count)
        await expect(title).toHaveAttribute('href', href!)
        await expect(title).toBeInViewport()
        await expect
          .poll(async () =>
            Math.abs((await card.evaluate(element => element.getBoundingClientRect().top)) - top),
          )
          .toBeLessThan(10)
      }
      await goBackAndExpectRestoredList()
      await page.goForward()
      await expect(page).toHaveURL(new URL(href!, listUrl).href)
      await expect(card).toBeHidden()
      await goBackAndExpectRestoredList()
    })
  })

  test.describe('post type URL enforcement', () => {
    test('/articles only shows article-type posts', async ({ page }) => {
      await navigateTo(page, '/articles')

      const main = page.locator('main')
      await expect(main.getByTestId('post-type-title-dropdown-trigger')).toContainText('Articles')
      await expect(
        main
          .getByTestId('post-card-type-badge-article')
          .or(main.getByTestId('empty-state-title'))
          .first(),
      ).toBeVisible()
      await expect(main.getByTestId('post-card-type-badge-review')).toHaveCount(0)
      await expect(main.getByTestId('post-card-type-badge-discussion')).toHaveCount(0)
      await expect(main.getByTestId('post-card-type-badge-blog_post')).toHaveCount(0)
      await expect(main.getByTestId('post-card-type-badge-experience')).toHaveCount(0)
    })

    test('/blog only shows blog_post-type posts', async ({ page }) => {
      await navigateTo(page, '/blog')

      const main = page.locator('main')
      await expect(main.getByTestId('post-type-title-dropdown-trigger')).toContainText(
        'Voucha Blog',
      )
      await expect(
        main
          .getByTestId('post-card-type-badge-blog_post')
          .or(main.getByTestId('empty-state-title'))
          .first(),
      ).toBeVisible()
      await expect(main.getByTestId('post-card-type-badge-article')).toHaveCount(0)
      await expect(main.getByTestId('post-card-type-badge-review')).toHaveCount(0)
      await expect(main.getByTestId('post-card-type-badge-discussion')).toHaveCount(0)
      await expect(main.getByTestId('post-card-type-badge-experience')).toHaveCount(0)
    })

    test('/reviews only shows review-type posts', async ({ page }) => {
      await navigateTo(page, '/reviews')

      const main = page.locator('main')
      await expect(main.getByTestId('post-type-title-dropdown-trigger')).toContainText('Reviews')
      await expect(
        main
          .getByTestId('post-card-type-badge-review')
          .or(main.getByTestId('empty-state-title'))
          .first(),
      ).toBeVisible()
      await expect(main.getByTestId('post-card-type-badge-article')).toHaveCount(0)
      await expect(main.getByTestId('post-card-type-badge-discussion')).toHaveCount(0)
      await expect(main.getByTestId('post-card-type-badge-blog_post')).toHaveCount(0)
      await expect(main.getByTestId('post-card-type-badge-experience')).toHaveCount(0)
    })
  })

  test.describe('ListFilters DOM order', () => {
    test('submit button appears after sort trigger in DOM order', async ({ page }) => {
      await navigateTo(page, '/posts')

      await expect(page.getByTestId('list-filters-sort-trigger')).toBeVisible()
      await expect(page.getByTestId('list-filters-search-submit')).toBeVisible()

      const submitFollowsSort = await page.evaluate(() => {
        const sort = document.querySelector('[data-pw="list-filters-sort-trigger"]')
        const submit = document.querySelector('[data-pw="list-filters-search-submit"]')
        if (!sort || !submit) return false
        return !!(sort.compareDocumentPosition(submit) & Node.DOCUMENT_POSITION_FOLLOWING)
      })
      expect(submitFollowsSort).toBe(true)
    })
  })

  test.describe('sort and search interaction', () => {
    test('Relevance sort appears when search is active', async ({ page }) => {
      await navigateTo(page, '/posts')

      await page.getByTestId('list-filters-sort-trigger').press(' ')
      await expect(page.getByTestId('list-filters-sort-option-relevance')).toBeHidden()
      await page.keyboard.press('Escape')

      // Search
      const searchInput = page.getByTestId('list-filters-search-input')
      await searchInput.pressSequentially('test')
      await searchInput.press('Enter')

      await expect(page).toHaveURL(/sort=relevance/)
      await page.getByTestId('list-filters-sort-trigger').press(' ')
      await expect(page.getByTestId('list-filters-sort-option-relevance')).toBeVisible()
    })
  })

  test.describe('signed-in pagination', () => {
    test('authenticated user sees posts on /posts', async ({ page }) => {
      await navigateTo(page, '/posts')

      await expect(page.getByTestId('post-type-title-dropdown-trigger')).toContainText('All')
      // Should not have public cache-control headers (verified in backend tests)
    })
  })
})

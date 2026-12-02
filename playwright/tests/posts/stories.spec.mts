import { test, expect } from '../../helpers/test.mts'
import {
  DESKTOP_VIEWPORT,
  navigateTo,
  randomSuffix,
  waitForBelowFoldHydration,
} from 'vouchington-tooling/playwright'
import { selectNewSort } from '../../helpers/list-filters.mts'
import { insertTestPost } from '../../../backend/test-helpers/entities/posts.mts'

const TEST_USER_ID = '019f0000-0000-7000-8000-000000000000'

test.describe('Stories Page', () => {
  test('sorts, toggles view mode, searches stories, and opens story detail', async ({ page }) => {
    const suffix = randomSuffix()
    const title = `Playwright Story ${suffix}`
    const slug = `pw-story-${suffix}`

    await insertTestPost({
      title,
      slug,
      createdById: TEST_USER_ID,
      markdown: 'Story body for playwright flow test.',
      postType: 'story',
    })

    await page.setViewportSize(DESKTOP_VIEWPORT)
    await navigateTo(page, '/stories')
    await waitForBelowFoldHydration(page)

    await expect(page.getByRole('heading', { level: 1 })).toContainText('Stories')

    await selectNewSort(page)
    await expect(page).toHaveURL(/[?&]sort=new/)

    const viewToggle = page.getByTestId('post-view-toggle-trigger')
    await expect(viewToggle).toBeEnabled()
    await viewToggle.click()
    const compactOption = page.getByTestId('post-view-toggle-compact')
    await expect(compactOption).toBeVisible()
    await compactOption.click()
    await expect(viewToggle).toHaveAttribute('aria-label', 'View: Compact')

    await viewToggle.click()
    const cardOption = page.getByTestId('post-view-toggle-card')
    await expect(cardOption).toBeVisible()
    await cardOption.click()
    await expect(viewToggle).toHaveAttribute('aria-label', 'View: Card')

    const searchInput = page.getByTestId('list-filters-search-input')
    await expect(searchInput).toBeVisible()
    await searchInput.fill(suffix)
    await page.getByTestId('list-filters-search-submit').click()

    await expect(page).toHaveURL(url => url.searchParams.get('q') === suffix)

    const card = page.getByTestId('post-card-root').and(page.locator(`[data-post-slug="${slug}"]`))
    await expect(card).toBeVisible()
    await card.getByTestId('post-card-title-link').click()

    await expect(page).toHaveURL(`/story/${slug}`)
    await expect(page.getByTestId('post-detail-type-badge-story')).toBeVisible()
    await expect(page.getByTestId('post-detail-heading')).toContainText(title)
  })
})

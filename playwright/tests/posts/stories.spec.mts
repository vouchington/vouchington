import { test, expect } from '../../helpers/test.mts'
import {
  DESKTOP_VIEWPORT,
  navigateTo,
  randomSuffix,
  requireTestValue,
  waitForBelowFoldHydration,
} from 'vouchington-tooling/playwright'
import { selectNewSort } from '../../helpers/list-filters.mts'
import { insertTestRssFeed } from '../../helpers/insert-test-rss-feed.mts'
import { createTestTopic } from '../../../backend/test-helpers/entities/create-test-entities.mts'
import { createTestRssFeedItemWithUrl } from '../../../backend/test-helpers/entities/test-entities.mts'
import { insertTestPost } from '../../../backend/test-helpers/entities/posts.mts'
import { insertTestPostStory } from '../../../backend/test-helpers/entities/post-stories.mts'
import {
  insertTestStory,
  setTestItemStoryId,
} from '../../../backend/test-helpers/entities/stories.mts'
import { createTestUser } from '../../../backend/test-helpers/index.mts'

test.describe('Stories Page', () => {
  test('sorts, toggles view mode, searches stories, and opens story detail', async ({ page }) => {
    const suffix = randomSuffix()
    const title = `Playwright Story ${suffix}`
    const slug = `pw-story-${suffix}`
    const author = requireTestValue(
      await createTestUser({ username: `pw-story-author-${suffix}` }),
      'Failed to create story author',
    )
    const topic = await createTestTopic({
      user: author,
      name: `Story source ${suffix}`,
      slug: `pw-story-source-${suffix}`,
    })
    const feed = await insertTestRssFeed(topic.id, suffix)
    const story = await insertTestStory({ title })
    const item = await createTestRssFeedItemWithUrl(feed.id)
    await setTestItemStoryId(item.id, story.id)
    const postId = await insertTestPost({
      title,
      slug,
      createdById: author.id,
      markdown: '',
      postType: 'story',
    })
    await insertTestPostStory(postId, story.id, author.id)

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

import { test, expect } from '../../helpers/test.mts'
import { navigateTo, randomSuffix, waitForBelowFoldHydration } from 'vouchington-tooling/playwright'
import { insertTestPost } from '../../../backend/test-helpers/entities/posts.mts'

const TEST_USER_ID = '019f0000-0000-7000-8000-000000000000'

test.describe('Blog Posts Page', () => {
  test('searches blog posts and opens a post detail page', async ({ page }) => {
    const suffix = randomSuffix()
    const title = `Playwright Blog ${suffix}`
    const slug = `pw-blog-${suffix}`

    await insertTestPost({
      title,
      slug,
      createdById: TEST_USER_ID,
      markdown: 'Blog body for playwright flow test.',
      postType: 'blog_post',
    })

    await navigateTo(page, '/blog')
    await waitForBelowFoldHydration(page)

    await expect(page.getByRole('heading', { level: 1 })).toContainText('Voucha Blog')
    const searchInput = page.getByLabel('Search list')
    await expect(searchInput).toBeVisible()
    await searchInput.fill(title)
    await page.getByRole('button', { name: 'Search', exact: true }).click()

    await expect(page).toHaveURL(url => url.searchParams.get('q') === title)

    const card = page.getByTestId('post-card-root').and(page.locator(`[data-post-slug="${slug}"]`))
    await expect(card).toBeVisible()
    await card.getByTestId('post-card-title-link').click()

    await expect(page).toHaveURL(`/blog-post/${slug}`)
    await expect(page.getByTestId('post-detail-type-badge-blog_post')).toBeVisible()
    await expect(page.getByTestId('post-detail-heading')).toContainText(title)
  })
})

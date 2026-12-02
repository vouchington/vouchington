import { test, expect } from '../../helpers/test.mts'
import { navigateTo } from 'vouchington-tooling/playwright'
import { selectNewSort } from '../../helpers/list-filters.mts'
import { insertTestLinkPostWithCrawl } from '../../../backend/test-helpers/entities/link-posts.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { PLAYWRIGHT_PODCAST_COVER_URL } from '../../../lambdas/test-helpers/playwright-image-urls.mts'

const TEST_USER_ID = '019f0000-0000-7000-8000-000000000000'

test.describe('Link post card', () => {
  test.use({ storageState: AUTH_STATE })

  test('link post with thumbnail shows article embed card in post list', async ({ page }) => {
    await insertTestLinkPostWithCrawl({
      createdById: TEST_USER_ID,
      crawlTitle: 'Test Article with Thumbnail',
      thumbnailUrl: PLAYWRIGHT_PODCAST_COVER_URL,
    })
    await navigateTo(page, '/posts')
    await selectNewSort(page)

    await expect(page.getByTestId('link-post-article-embed-card').first()).toBeVisible()
  })
})

import { expect, test } from '../../helpers/test.mts'
import { navigateTo, waitForBelowFoldHydration } from 'vouchington-tooling/playwright'

// Seed data: Review post '019c64e6-f720-7002-a002-000000000001'
// Tests run anonymously — AnonymousStructuredDataScript renders JSON-LD only for
// unauthenticated viewers, so we need the anonymous code path to exercise both
// the hydration warning and the script-tag warning.

const REVIEW_ID = '019c64e6-f720-7002-a002-000000000001'
const REVIEW_SLUG = 'great-travel-card'
const REVIEW_TITLE = 'Great travel card'
const REVIEW_PATH = `/review/${REVIEW_ID}`

test.describe('review page — no render errors', () => {
  test(
    'hard navigation: no hydration or script-tag warnings',
    { tag: '@smoke' },
    async ({ page }) => {
      await navigateTo(page, REVIEW_PATH)

      await expect(page.getByTestId('post-detail-type-badge-review')).toBeVisible()
    },
  )

  test('soft navigation from home: no hydration or script-tag warnings', async ({ page }) => {
    // Start at the home page so the transition to /review is a client-side SPA
    // navigation via Next.js <Link>, exercising React rendering the JSON-LD <script>
    // tag on the client rather than server-rendered HTML.
    await navigateTo(page, '/')
    await waitForBelowFoldHydration(page)

    await page.getByRole('link', { name: /Honest reviews from people you trust\./ }).click()
    await expect(page).toHaveURL(/\/reviews$/)
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Reviews')

    await page.getByLabel('Search list').fill(REVIEW_TITLE)
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await expect(page).toHaveURL(
      url => url.pathname === '/reviews' && url.searchParams.get('q') === REVIEW_TITLE,
    )

    const seededCard = page
      .getByTestId('post-card-root')
      .and(page.locator(`[data-post-slug="${REVIEW_SLUG}"]`))
    await expect(seededCard).toBeVisible()
    await seededCard.getByTestId('post-card-title-link').click()
    await expect(page).toHaveURL(`/review/${REVIEW_SLUG}`)
    await expect(page.getByTestId('post-detail-type-badge-review')).toBeVisible()
  })
})

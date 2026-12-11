import { navigateTo, waitForBelowFoldHydration } from '../../helpers/hydration.mts'
import { test, expect, type Page } from '../../helpers/test.mts'
import { loginAsTestUser as loginAsAdmin } from '../../helpers/auth.mts'
import { openRadixDropdown } from 'vouchington-tooling/playwright'
import {
  seedTopicRecommendation,
  searchRecommendations,
} from '../../helpers/topic-recommendations.mts'
import { SHORT_WAIT_TIMEOUT_MS } from '../../helpers/timeouts.mts'

async function selectRecommendationStatus(
  page: Page,
  label: 'Pending' | 'Approved' | 'Rejected',
): Promise<void> {
  await waitForBelowFoldHydration(page)
  const statusFilter = page.getByRole('combobox', { name: 'Status' })
  await expect(statusFilter).toBeVisible()
  await openRadixDropdown(statusFilter)
  const option = page.getByRole('option', { name: label })
  await expect(option).toBeAttached()
  await option.click()
}

test.describe('Topic Recommendations page', () => {
  test('unauthenticated users are redirected to login from /topic-recommendations', async ({
    page,
  }) => {
    await navigateTo(page, '/topic-recommendations')
    await expect(page).toHaveURL(/\/login/)
  })

  test('admin sees breadcrumbs on the topic recommendations page', async ({ page }) => {
    await loginAsAdmin(page)
    await navigateTo(page, '/topic-recommendations')

    await expect(page.getByTestId('topic-recommendations-heading')).toBeVisible()
    // Breadcrumbs rendered at top
    await expect(page.getByRole('navigation', { name: 'breadcrumb' })).toBeVisible()
    await expect(page.getByTestId('breadcrumb-link-topics')).toBeVisible()
  })

  test('admin sees the seeded pending recommendation', async ({ page }) => {
    await loginAsAdmin(page)
    await using cleanup = new AsyncDisposableStack()
    const { topicTitle } = await seedTopicRecommendation(page, cleanup, 'pending')
    await navigateTo(page, '/topic-recommendations')
    await searchRecommendations(page, topicTitle)

    await expect(page.getByTestId('topic-recommendations-table')).toBeVisible()
    await expect(page.getByText(topicTitle)).toBeVisible()
    await expect(
      page
        .getByRole('row')
        .filter({ hasText: topicTitle })
        .getByTestId('topic-recommendations-table-row-open-post-from-topic'),
    ).toBeVisible()
    await expect(
      page
        .getByRole('row')
        .filter({ hasText: topicTitle })
        .getByTestId('topic-recommendations-table-row-open-post-from-date'),
    ).toBeVisible()
  })

  test('submitter username link is visible in the row', async ({ page }) => {
    await loginAsAdmin(page)
    await using cleanup = new AsyncDisposableStack()
    const { topicTitle } = await seedTopicRecommendation(page, cleanup, 'pending')
    await navigateTo(page, '/topic-recommendations')
    await searchRecommendations(page, topicTitle)

    await expect(page.getByTestId('topic-recommendations-table')).toBeVisible()
    // The row for the seeded pending rec shows the submitter link
    const submitterLink = page
      .getByRole('row')
      .filter({ hasText: topicTitle })
      .getByTestId('topic-recommendation-row-submitter')
    await expect(submitterLink).toBeVisible()
  })

  test('status filter defaults to all when no status param', async ({ page }) => {
    await loginAsAdmin(page)
    await navigateTo(page, '/topic-recommendations')

    const statusFilter = page.getByTestId('topic-recommendation-status-filter')
    await expect(statusFilter).toBeVisible()
    await expect(statusFilter).toContainText('All')
  })

  test('status filter "All" removes status param from URL', async ({ page }) => {
    await loginAsAdmin(page)
    await navigateTo(page, '/topic-recommendations')

    // Select an explicit status first so selecting "All" produces an observable URL change
    await selectRecommendationStatus(page, 'Pending')
    await expect(page).toHaveURL(/[?&]status=pending(?:&|$)/)
    await expect(page.getByRole('combobox', { name: 'Status' })).toContainText('Pending')

    const statusFilter = page.getByTestId('topic-recommendation-status-filter')
    await expect(statusFilter).toBeVisible()
    await openRadixDropdown(statusFilter)
    const allOption = page.getByTestId('topic-recommendation-status-option-all')
    await expect(allOption).toBeAttached()
    await allOption.click()

    // "All" deletes the status param — URL returns to base path
    await expect(page).not.toHaveURL(/[?&]status=/)
    await expect(page.getByTestId('topic-recommendations-table')).toBeVisible()
  })

  test('search input filters recommendations by title', async ({ page }) => {
    await loginAsAdmin(page)
    await using cleanup = new AsyncDisposableStack()
    const { topicSlug, topicTitle } = await seedTopicRecommendation(page, cleanup, 'pending')
    await navigateTo(page, '/topic-recommendations')

    const searchInput = page.getByTestId('list-filters-search-input')
    await searchInput.fill(topicSlug)
    await page.getByTestId('list-filters-search-submit').click()

    await expect(page).toHaveURL(new RegExp(`q=${encodeURIComponent(topicSlug)}`))
    await expect(page.getByText(topicTitle)).toBeVisible()
  })

  test('clicking recommendation title opens the modal', async ({ page }) => {
    await loginAsAdmin(page)
    await using cleanup = new AsyncDisposableStack()
    const { topicTitle } = await seedTopicRecommendation(page, cleanup, 'pending')
    await navigateTo(page, '/topic-recommendations')
    await searchRecommendations(page, topicTitle)

    await expect(page.getByTestId('topic-recommendations-table')).toBeVisible()

    const titleBtn = page
      .getByTestId('topic-recommendation-row-title')
      .filter({ hasText: topicTitle })
    await expect(titleBtn).toBeVisible()
    await titleBtn.click()

    await expect(page.getByRole('dialog')).toBeVisible()
    // Dialog shows the recommendation title in its header
    await expect(page.getByRole('dialog').getByText(topicTitle)).toBeVisible()
  })

  test('modal shows prev/next navigation buttons', async ({ page }) => {
    await loginAsAdmin(page)
    await using cleanup = new AsyncDisposableStack()
    const { topicTitle } = await seedTopicRecommendation(page, cleanup, 'pending')
    await navigateTo(page, '/topic-recommendations')
    await searchRecommendations(page, topicTitle)

    await expect(page.getByTestId('topic-recommendations-table')).toBeVisible()

    const titleBtn = page
      .getByTestId('topic-recommendation-row-title')
      .filter({ hasText: topicTitle })
    await expect(titleBtn).toBeVisible()
    await titleBtn.click()

    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.getByTestId('topic-recommendation-dialog-previous')).toBeVisible()
    await expect(dialog.getByTestId('topic-recommendation-dialog-next')).toBeVisible()
    await expect(dialog.getByTestId('topic-recommendation-dialog-footer')).toBeVisible()
  })

  test('admin sees similarity panels in dialog after opening a recommendation', async ({
    page,
  }) => {
    await loginAsAdmin(page)
    await using cleanup = new AsyncDisposableStack()
    const { topicTitle } = await seedTopicRecommendation(page, cleanup, 'pending')
    await navigateTo(page, '/topic-recommendations')
    await searchRecommendations(page, topicTitle)

    await expect(page.getByTestId('topic-recommendations-table')).toBeVisible()

    // Open the pending recommendation dialog
    const titleBtn = page
      .getByTestId('topic-recommendation-row-title')
      .filter({ hasText: topicTitle })
    await expect(titleBtn).toBeVisible()
    await titleBtn.click()

    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()

    // The pre-filled topic_title drives the similarity query (length > 3)
    // Panels should appear after the debounce fires and API responds
    await expect(dialog.getByTestId('similarity-panels')).toBeVisible({
      timeout: SHORT_WAIT_TIMEOUT_MS,
    })
    await expect(dialog.getByText('Similar topics')).toBeVisible()
    await expect(dialog.getByText('Similar news')).toBeVisible()
    await expect(dialog.getByText('Similar posts')).toBeVisible()
  })

  test('admin sees quick Approve and Reject row buttons', async ({ page }) => {
    await loginAsAdmin(page)
    await using cleanup = new AsyncDisposableStack()
    const { topicTitle } = await seedTopicRecommendation(page, cleanup, 'pending')
    await navigateTo(page, '/topic-recommendations')
    await searchRecommendations(page, topicTitle)

    await expect(page.getByTestId('topic-recommendations-table')).toBeVisible()

    const row = page.getByRole('row').filter({ hasText: topicTitle })
    await expect(row.getByTestId('topic-recommendation-row-approve')).toBeVisible()
    await expect(row.getByTestId('topic-recommendation-row-reject')).toBeVisible()
  })

  test('approved recommendation shows approved-info in modal', async ({ page }) => {
    await loginAsAdmin(page)
    await using cleanup = new AsyncDisposableStack()
    const { topicTitle } = await seedTopicRecommendation(page, cleanup, 'approved')
    await navigateTo(page, '/topic-recommendations')
    await searchRecommendations(page, topicTitle)
    await selectRecommendationStatus(page, 'Approved')
    await expect(page).toHaveURL(
      url =>
        url.searchParams.get('status') === 'approved' && url.searchParams.get('q') === topicTitle,
    )
    await expect(page.getByRole('combobox', { name: 'Status' })).toContainText('Approved')

    await expect(page.getByTestId('topic-recommendations-table')).toBeVisible()

    const titleBtn = page
      .getByTestId('topic-recommendation-row-title')
      .filter({ hasText: topicTitle })
    await expect(titleBtn).toBeVisible()
    await titleBtn.click()

    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.getByTestId('topic-recommendation-approved-info')).toBeVisible()
    await expect(dialog.getByTestId('topic-recommendation-view-topic-link')).toBeVisible()
  })

  test('rejected recommendation shows rejected-info in modal', async ({ page }) => {
    await loginAsAdmin(page)
    await using cleanup = new AsyncDisposableStack()
    const { topicTitle } = await seedTopicRecommendation(page, cleanup, 'rejected')
    await navigateTo(page, '/topic-recommendations')
    await searchRecommendations(page, topicTitle)
    await selectRecommendationStatus(page, 'Rejected')
    await expect(page).toHaveURL(
      url =>
        url.searchParams.get('status') === 'rejected' && url.searchParams.get('q') === topicTitle,
    )
    await expect(page.getByRole('combobox', { name: 'Status' })).toContainText('Rejected')

    await expect(page.getByTestId('topic-recommendations-table')).toBeVisible()

    const titleBtn = page
      .getByTestId('topic-recommendation-row-title')
      .filter({ hasText: topicTitle })
    await expect(titleBtn).toBeVisible()
    await titleBtn.click()

    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.getByTestId('topic-recommendation-rejected-info')).toBeVisible()
  })
})

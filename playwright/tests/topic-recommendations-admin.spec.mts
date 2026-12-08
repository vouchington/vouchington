import { navigateTo, reloadPage, waitForBelowFoldHydration } from '../helpers/hydration.mts'
import { expect, test, withMonitoredPage, type Page } from '../helpers/test.mts'
import { loginAsTestUser as loginAsAdmin, loginAsUser } from '../helpers/auth.mts'
import { searchRecommendations } from '../helpers/topic-recommendations.mts'
import { openRadixDropdown, randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
import {
  CONTRIBUTING_USER_AGE_MS,
  createTestUserWithAge,
} from '../../backend/test-helpers/index.mts'

async function submitTopicRecommendation(page: Page): Promise<number> {
  const createResponse = page.waitForResponse(
    response => response.url().endsWith('/api/v1/posts') && response.request().method() === 'POST',
  )

  await page.getByTestId('topic-recommendation-form-submit').click()
  return (await createResponse).status()
}

test.describe('Topic Recommendations — Admin', () => {
  test('admin can reject a pending recommendation', async ({ page, browser }, testInfo) => {
    const user = requireTestValue(
      await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS, {
        username: `topic-rec-reject-${randomSuffix()}`,
      }),
      'Failed to create test user',
    )

    const stamp = randomSuffix()
    const topicTitle = `Reject Topic ${stamp}`
    const topicSlug = `reject-topic-${stamp}`

    await loginAsUser(page, user.id)
    await navigateTo(page, '/topic-recommendations/create')
    await page.getByTestId('topic-recommendation-form-topic-title').fill(topicTitle)
    await page.getByTestId('topic-recommendation-form-topic-slug').fill(topicSlug)
    await page
      .getByTestId('topic-recommendation-form-topic-markdown')
      .fill('A topic that will be rejected by an admin.')
    await page
      .getByTestId('topic-recommendation-form-markdown')
      .fill('This recommendation exists only to test admin rejection.')
    expect(await submitTopicRecommendation(page)).toBe(201)
    await expect(page).toHaveURL(/\/topic-recommendations$/)

    await withMonitoredPage(browser, testInfo, async adminPage => {
      await loginAsAdmin(adminPage)
      await navigateTo(adminPage, '/topic-recommendations')
      await searchRecommendations(adminPage, topicTitle)
      await expect(adminPage).toHaveURL(url => url.searchParams.get('q') === topicTitle)

      const row = adminPage.getByTestId(`topic-recommendation-row-${topicSlug}`)
      await expect(row).toBeVisible()
      await row.getByTestId('topic-recommendation-row-title').click()

      const dialog = adminPage.getByRole('dialog')
      await expect(dialog).toBeVisible()

      const rejectButton = adminPage.getByTestId('topic-recommendation-dialog-reject')
      await expect(rejectButton).toBeEnabled()
      await rejectButton.click()

      // After rejection the dialog closes and the page refreshes; the status filter is unchanged.
      // Filter to the rejected view to verify the badge.
      await expect(dialog).toBeHidden()
      await waitForBelowFoldHydration(adminPage)
      const statusFilter = adminPage.getByRole('combobox', { name: 'Status' })
      await expect(statusFilter).toBeVisible()
      await openRadixDropdown(statusFilter)
      const rejectedOption = adminPage.getByRole('option', { name: 'Rejected' })
      await expect(rejectedOption).toBeAttached()
      await rejectedOption.click()
      await expect(adminPage).toHaveURL(
        url =>
          url.searchParams.get('status') === 'rejected' && url.searchParams.get('q') === topicTitle,
      )
      await expect(statusFilter).toContainText('Rejected')

      const badge = adminPage
        .getByTestId(`topic-recommendation-row-${topicSlug}`)
        .getByRole('cell')
        .filter({ hasText: 'rejected' })
      await expect(badge).toBeVisible()
    })
  })

  test('admin can edit recommendation fields and save changes', async ({
    page,
    browser,
  }, testInfo) => {
    const user = requireTestValue(
      await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS, {
        username: `topic-rec-save-${randomSuffix()}`,
      }),
      'Failed to create test user',
    )

    const stamp = randomSuffix()
    const topicTitle = `Save Topic ${stamp}`
    const topicSlug = `save-topic-${stamp}`

    await loginAsUser(page, user.id)
    await navigateTo(page, '/topic-recommendations/create')
    await page.getByTestId('topic-recommendation-form-topic-title').fill(topicTitle)
    await page.getByTestId('topic-recommendation-form-topic-slug').fill(topicSlug)
    await page
      .getByTestId('topic-recommendation-form-topic-markdown')
      .fill('A topic whose fields will be edited by an admin.')
    await page
      .getByTestId('topic-recommendation-form-markdown')
      .fill('This recommendation exists only to test admin field editing.')
    expect(await submitTopicRecommendation(page)).toBe(201)
    await expect(page).toHaveURL(/\/topic-recommendations$/)

    await withMonitoredPage(browser, testInfo, async adminPage => {
      await loginAsAdmin(adminPage)
      await navigateTo(adminPage, '/topic-recommendations')
      await searchRecommendations(adminPage, topicTitle)
      await expect(adminPage).toHaveURL(url => url.searchParams.get('q') === topicTitle)

      const row = adminPage.getByTestId(`topic-recommendation-row-${topicSlug}`)
      await expect(row).toBeVisible()
      await row.getByTestId('topic-recommendation-row-title').click()

      const dialog = adminPage.getByRole('dialog')
      await expect(dialog).toBeVisible()

      const updatedTitle = `${topicTitle} Updated`
      const titleInput = adminPage.getByLabel('Topic title')
      await titleInput.clear()
      await titleInput.pressSequentially(updatedTitle)

      const saved = adminPage.waitForResponse(
        res => /\/api\/v1\/posts\/[^/]+$/.test(res.url()) && res.request().method() === 'PATCH',
      )
      await adminPage.getByTestId('topic-recommendation-dialog-save').click()
      expect((await saved).ok()).toBe(true)

      await reloadPage(adminPage)
      await expect(adminPage).toHaveURL(url => url.searchParams.get('q') === topicTitle)
      await expect(row.getByTestId('topic-recommendation-row-title')).toHaveText(updatedTitle)
    })
  })

  test('search filters recommendations by query string', async ({ page, browser }, testInfo) => {
    const userA = requireTestValue(
      await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS, {
        username: `topic-rec-search-a-${randomSuffix()}`,
      }),
      'Failed to create test user A',
    )
    const userB = requireTestValue(
      await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS, {
        username: `topic-rec-search-b-${randomSuffix()}`,
      }),
      'Failed to create test user B',
    )

    const stampA = randomSuffix()
    const titleA = `SearchA Topic ${stampA}`
    const slugA = `searcha-topic-${stampA}`

    const stampB = randomSuffix()
    const titleB = `SearchB Topic ${stampB}`
    const slugB = `searchb-topic-${stampB}`

    // User A creates recommendation A
    await loginAsUser(page, userA.id)
    await navigateTo(page, '/topic-recommendations/create')
    await page.getByTestId('topic-recommendation-form-topic-title').fill(titleA)
    await page.getByTestId('topic-recommendation-form-topic-slug').fill(slugA)
    await page
      .getByTestId('topic-recommendation-form-topic-markdown')
      .fill('Topic A for search filter test.')
    await page
      .getByTestId('topic-recommendation-form-markdown')
      .fill('User A recommends this topic for search filter testing.')
    expect(await submitTopicRecommendation(page)).toBe(201)
    await expect(page).toHaveURL(/\/topic-recommendations$/)

    // User B creates recommendation B
    await withMonitoredPage(browser, testInfo, async userBPage => {
      await loginAsUser(userBPage, userB.id)
      await navigateTo(userBPage, '/topic-recommendations/create')
      await userBPage.getByTestId('topic-recommendation-form-topic-title').fill(titleB)
      await userBPage.getByTestId('topic-recommendation-form-topic-slug').fill(slugB)
      await userBPage
        .getByTestId('topic-recommendation-form-topic-markdown')
        .fill('Topic B for search filter test.')
      await userBPage
        .getByTestId('topic-recommendation-form-markdown')
        .fill('User B recommends this topic for search filter testing.')
      expect(await submitTopicRecommendation(userBPage)).toBe(201)
      await expect(userBPage).toHaveURL(/\/topic-recommendations$/)
    })

    // Login as admin and test search filtering
    await withMonitoredPage(browser, testInfo, async adminPage => {
      await loginAsAdmin(adminPage)
      await navigateTo(adminPage, '/topic-recommendations')

      // Search for A — should show A, not B
      await searchRecommendations(adminPage, titleA)
      await expect(adminPage).toHaveURL(url => url.searchParams.get('q') === titleA)
      await expect(adminPage.getByTestId(`topic-recommendation-row-${slugA}`)).toBeVisible()
      await expect(adminPage.getByTestId(`topic-recommendation-row-${slugB}`)).toBeHidden()

      // Search for B — should show B, not A
      await searchRecommendations(adminPage, titleB)
      await expect(adminPage).toHaveURL(url => url.searchParams.get('q') === titleB)
      await expect(adminPage.getByTestId(`topic-recommendation-row-${slugB}`)).toBeVisible()
      await expect(adminPage.getByTestId(`topic-recommendation-row-${slugA}`)).toBeHidden()
    })
  })
})

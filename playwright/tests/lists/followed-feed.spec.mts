import { test, expect } from '../../helpers/test.mts'
import { loginAsUser, withCleanUser } from '../../helpers/auth.mts'
import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { createTestUser, insertTestList } from '../../../backend/test-helpers/index.mts'
import { randomSuffix } from '@vouchington/playwright'

test('the active Lists tab fits inside the news filter row on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await withCleanUser(page)
  await navigateTo(page, '/feed/news/lists')
  const tab = page.getByTestId('followed-lists-tab')
  await expect(tab).toHaveAttribute('aria-current', 'page')
  await expect(tab).toBeInViewport({ ratio: 1 })
  const following = page.getByRole('link', { name: 'Following', exact: true })
  await following.click()
  await expect(following).toHaveAttribute('aria-current', 'page')
  await expect(following).toBeInViewport({ ratio: 1 })
})

test('a reader sees new items from a followed public list in the news Lists tab', async ({
  page: initialPage,
  withMonitoredPage,
}) => {
  const reader = await withCleanUser(initialPage)
  const owner = await createTestUser()
  const list = await insertTestList({
    ownerUserId: owner.id,
    name: `PW Followed List ${randomSuffix()}`,
    visibility: 'public',
  })

  // This public list URL is the shared entry point the reader follows.
  await navigateTo(initialPage, `/list/${list.id}`)
  const followButton = initialPage.getByTestId('list-follow-button')
  await expect(followButton).toHaveAttribute('aria-pressed', 'false')
  await expect(followButton).toBeEnabled()
  await followButton.click()
  await expect(followButton).toHaveAttribute('aria-pressed', 'true')

  // Switch to the owner and add a news item through the list checklist UI.
  await withMonitoredPage(async page => {
    await loginAsUser(page, owner.id)
    await navigateTo(page, '/news')
    const article = page.getByTestId('news-item-card').filter({ visible: true }).first()
    const more = article.getByTestId('news-item-show-more-link')
    await expect(more).toBeEnabled()
    await more.click()
    const dialog = page.getByTestId('rss-feed-item-modal')
    await dialog.getByRole('button', { name: 'More actions', exact: true }).click()
    await page.getByTestId('add-to-list-menu-item').click()
    const checkbox = page
      .getByTestId('add-to-list-checklist')
      .getByRole('checkbox', { name: list.name })
    await checkbox.click()
    await expect(checkbox).toBeChecked()
  })

  // This is the reader's first feed page after switching back to their session.
  await withMonitoredPage(async page => {
    await loginAsUser(page, reader.id)
    await navigateTo(page, '/feed/news')
    const tab = page.getByTestId('followed-lists-tab')
    await expect(tab).toBeEnabled()
    await tab.click()
    await expect(page).toHaveURL('/feed/news/lists')
    await expect(page.getByTestId('feed-view-toggle-trigger')).toBeEnabled()
    const row = page.getByTestId('news-item-card')
    await expect(row.getByRole('link', { name: list.name, exact: true })).toBeVisible()
    await row.getByTestId('news-item-show-more-link').click()
    await expect(page.getByTestId('rss-feed-item-modal').getByTestId('mark-unread')).toBeVisible()
    await expect(page).toHaveURL(/\/feed\/news\/lists\?rss_item=/)
    await page.goBack()
    await expect(page).toHaveURL('/feed/news/lists')
    // Request a fresh server page to check persisted state independently of the router cache.
    await reloadPage(page)
    await row.getByTestId('mark-unread').click()
    await expect(row.getByTestId('mark-unread')).toBeHidden()
    await expect(page).toHaveURL('/feed/news/lists')
    await expect(row).toBeVisible()
  })
})

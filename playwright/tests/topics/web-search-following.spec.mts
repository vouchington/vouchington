import { randomSuffix } from '@vouchington/playwright'
import { withCleanUser } from '../../helpers/auth.mts'
import { navigateTo, waitForBelowFoldHydration } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { followUser, insertEntityRelation } from '../../../backend/test-helpers/index.mts'
import { insertVouchedLink } from '../../helpers/web-search-vouch.mts'

test('sorts followed links by most vouched and keeps the order on Community', async ({ page }) => {
  const viewer = await withCleanUser(page)
  const popular = await insertVouchedLink()
  const second = await insertVouchedLink()
  await followUser(viewer, popular.voucher)
  await followUser(viewer, second.voucher)
  await insertEntityRelation('relation__user__vouch__url', second.voucher.id, popular.urlId)
  const latest = await insertVouchedLink()
  await followUser(viewer, latest.voucher)
  await navigateTo(page, '/')
  const intents = page.getByTestId('navbar').getByTestId('intent-switcher-trigger')
  await expect(intents).toBeEnabled()
  await intents.click()
  await page.getByTestId('intent-switcher-item-web-search').click()
  await page.getByTestId('web-search-tab-following').click()
  await expect(page.getByTestId('web-search-result-item').first()).toContainText(latest.host)
  await waitForBelowFoldHydration(page)
  await page.getByTestId('list-filters-sort-trigger').click()
  await page.getByTestId('list-filters-sort-option-most_vouched').click()
  await expect(page.getByTestId('web-search-result-item').first()).toContainText(popular.host)
  await page.getByTestId('web-search-tab-community').click()
  await expect(page).toHaveURL('/web-search?scope=community&sort=most_vouched')
  const main = page.getByRole('main')
  await main.getByTestId('client-search-input').pressSequentially(`site:${popular.host}`)
  await main.getByTestId('client-search-submit').click()
  await expect(page).toHaveURL(
    url =>
      url.searchParams.get('sort') === 'most_vouched' &&
      url.searchParams.get('query') === `site:${popular.host}`,
  )
  await page.setViewportSize({ width: 320, height: 640 })
  await expect(page.getByTestId('list-filters-sort-trigger')).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})

test('previews a surprise and keeps keyboard focus through another pick and close', async ({
  page,
}) => {
  const viewer = await withCleanUser(page)
  const a = await insertVouchedLink()
  const b = await insertVouchedLink()
  await followUser(viewer, a.voucher)
  await followUser(viewer, b.voucher)
  await navigateTo(page, '/')
  const intents = page.getByTestId('navbar').getByTestId('intent-switcher-trigger')
  await expect(intents).toBeEnabled()
  await intents.click()
  await page.getByTestId('intent-switcher-item-web-search').click()
  await page.getByTestId('web-search-tab-following').click()
  await expect(page.getByTestId('web-search-result-item')).toHaveCount(2)
  await waitForBelowFoldHydration(page)
  const trigger = page.getByTestId('web-search-surprise')
  await trigger.click()
  const link = page.getByTestId('web-search-open-link')
  await expect(link).toBeVisible()
  const first = await link.getAttribute('href')
  const next = page.getByTestId('web-search-another')
  await next.focus()
  await next.press('Enter')
  await expect(link).toHaveAttribute(
    'href',
    first === `https://${a.host}/page` ? `https://${b.host}/page` : `https://${a.host}/page`,
  )
  await expect(next).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
})

test('a follower opens the voucher’s profile and reports the public note', async ({
  page,
  withMonitoredPage,
}) => {
  const host = `pw-note-${randomSuffix()}.example.com`
  const note = 'The map on this page helped me plan my walk.'
  const author = await withCleanUser(page)
  await navigateTo(page, '/web-search')
  await page.getByTestId('vouch-link-open').click()
  await page.getByTestId('vouch-link-input').fill(`${host}/walk`)
  await page.getByTestId('vouch-link-note').fill(note)
  await page.getByTestId('vouch-link-submit').click()
  await expect(page.getByTestId('vouch-link-list')).toBeVisible()
  await withMonitoredPage(async reader => {
    const follower = await withCleanUser(reader)
    await followUser(follower, author)
    await navigateTo(reader, '/web-search')
    await reader.getByTestId('web-search-tab-following').click()
    const item = reader.getByTestId('web-search-result-item').filter({ hasText: host })
    await expect(item.getByText(note)).toBeVisible()
    await item.getByTestId('user-link').filter({ hasText: author.username! }).click()
    await expect(reader).toHaveURL(`/user/${author.username}/vouched`)
    await expect(reader.getByText(note)).toBeVisible()
    await waitForBelowFoldHydration(reader)
    await reader.getByTestId('report-vouch-note').click()
    await reader.getByTestId('report-menu-item').click()
    await reader.getByTestId('report-reason-spam').click()
    await reader.getByTestId('report-submit').click()
    await expect(reader.getByTestId('report-success-message')).toBeVisible()
  })
})

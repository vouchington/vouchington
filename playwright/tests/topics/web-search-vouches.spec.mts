import { randomSuffix } from '@vouchington/playwright'
import { withCleanUser } from '../../helpers/auth.mts'
import { navigateTo, reloadPage, waitForBelowFoldHydration } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import {
  createTestUser,
  followUser,
  insertEntityRelation,
  insertTestUrl,
  insertTestUrlHostname,
} from '../../../backend/test-helpers/index.mts'

async function insertVouchedLink() {
  const host = `pw-vouched-${randomSuffix()}.example.com`
  const hostnameId = await insertTestUrlHostname({ hostname: host, is_crawlable: true })
  const urlId = await insertTestUrl({ url: `https://${host}/page`, hostnameId })
  const voucher = await createTestUser({ username: `pw-voucher-${randomSuffix()}` })
  if (!voucher) throw new Error('Failed to create the vouching user')
  await insertEntityRelation('relation__user__vouch__url', voucher.id, urlId)
  return { host, voucher, urlId }
}

test.describe('Web search link vouches', () => {
  test('adds and removes a vouch on a link from a followed person', async ({ page }) => {
    const { host, voucher } = await insertVouchedLink()
    const viewer = await withCleanUser(page)
    await followUser(viewer, voucher)

    await navigateTo(page, '/web-search')
    await page.getByTestId('web-search-tab-following').click()
    await expect(page).toHaveURL('/web-search?scope=following')

    const item = page.getByTestId('web-search-result-item').filter({ hasText: host })
    await expect(item.getByTestId('link-endorsements')).toContainText(voucher.username!)
    await expect(item.getByTestId('link-vouch-count')).toContainText('1')
    await waitForBelowFoldHydration(page)

    const button = item.getByTestId('link-vouch-button')
    await button.click()
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    await expect(item.getByTestId('link-vouch-count')).toContainText('2')

    await reloadPage(page)
    await waitForBelowFoldHydration(page)
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    await button.click()
    await expect(button).toHaveAttribute('aria-pressed', 'false')
    await expect(item.getByTestId('link-vouch-count')).toContainText('1')
  })

  test('submits a link, then finds it in Community by its site', async ({ page }) => {
    const host = `pw-submitted-${randomSuffix()}.example.com`
    await withCleanUser(page)
    await navigateTo(page, '/web-search')
    await page.getByTestId('web-search-tab-community').click()
    await expect(page).toHaveURL('/web-search?scope=community')
    await waitForBelowFoldHydration(page)

    await page.getByTestId('vouch-link-open').click()
    const form = page.getByTestId('vouch-link-form')
    await form.getByTestId('vouch-link-input').fill(`${host}/page`)
    await form.getByTestId('vouch-link-submit').click()
    await expect(page.getByTestId('vouch-link-list')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('vouch-link-open')).toBeFocused()

    const main = page.getByRole('main')
    await main.getByTestId('client-search-input').pressSequentially(`site:${host}`)
    await main.getByTestId('client-search-submit').click()
    await expect(page).toHaveURL(
      url =>
        url.searchParams.get('query') === `site:${host}` &&
        url.searchParams.get('scope') === 'community',
    )
    const items = page.getByTestId('web-search-result-item')
    await expect(items).toHaveCount(1)
    await expect(items.getByTestId('link-vouch-button')).toHaveAttribute('aria-pressed', 'true')
  })

  test('manages a vouch from the Web Search header', async ({ page }) => {
    const host = `pw-manage-${randomSuffix()}.example.com`
    await withCleanUser(page)
    await navigateTo(page, '/')
    const intents = page.getByTestId('navbar').getByTestId('intent-switcher-trigger')
    await expect(intents).toBeEnabled()
    await intents.click()
    await page.getByTestId('intent-switcher-item-web-search').click()
    await expect(page).toHaveURL('/web-search')
    await waitForBelowFoldHydration(page)
    await page.getByTestId('vouch-link-open').click()
    await page.getByTestId('vouch-link-input').fill(`${host}/page`)
    await page.getByTestId('vouch-link-submit').click()
    const dialog = page.getByRole('dialog')
    const saved = dialog.getByRole('status')
    await expect(saved).toBeVisible()
    await expect(saved).toHaveCSS('display', 'block')
    const address = saved.getByText(host, { exact: false })
    await expect(address).toHaveCSS('-webkit-line-clamp', '2')
    const sentence = saved.getByText('You vouched for this link.', { exact: true })
    expect(await address.evaluate(el => el.getBoundingClientRect().top)).toBeGreaterThan(
      await sentence.evaluate(el => el.getBoundingClientRect().bottom),
    )
    await dialog.getByTestId('vouch-link-undo').click()
    await expect(page.getByTestId('vouch-link-input')).toHaveValue(`${host}/page`)
    await page.getByTestId('vouch-link-submit').click()
    await page.getByTestId('vouch-link-list').click()
    await expect(page).toHaveURL('/my/urls/vouched')
    await waitForBelowFoldHydration(page)
    await expect(page.getByTestId('my-urls-vouched-page')).toBeVisible()
    const row = page
      .getByTestId('vouched-links-list')
      .getByTestId('relation-row')
      .filter({ hasText: host })
    await row.getByTestId('vouched-link-remove').click()
    await expect(row).toHaveCount(0)
    await page.getByTestId('vouched-link-undo').click()
    await expect(row).toBeFocused()
    await reloadPage(page)
    await expect(row).toBeVisible()
  })

  test('aligns the header action with Search and stacks it after the description on a phone', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await navigateTo(page, '/web-search')
    const action = page.getByTestId('vouch-link-login')
    await expect(action).toBeVisible()
    const search = page.getByRole('main').getByTestId('client-search-submit')
    const right = (element: Element) => element.getBoundingClientRect().right
    await expect.poll(() => action.evaluate(right)).toBeCloseTo(await search.evaluate(right), 0)
    await page.setViewportSize({ width: 320, height: 640 })
    const description = page.getByTestId('page-header-description')
    await expect
      .poll(() => action.evaluate(el => el.getBoundingClientRect().top))
      .toBeGreaterThan(await description.evaluate(el => el.getBoundingClientRect().bottom))
  })

  test('sends signed-out visitors to sign in', async ({ page }) => {
    const { host, voucher } = await insertVouchedLink()
    await navigateTo(page, '/web-search')
    const main = page.getByRole('main')
    // The unique site keeps this read clear of results another test cached.
    await main.getByTestId('client-search-input').pressSequentially(`site:${host}`)
    await main.getByTestId('client-search-submit').click()
    const item = page.getByTestId('web-search-result-item')
    await expect(item).toHaveCount(1)
    await expect(item.getByTestId('link-vouch-login')).toHaveAttribute('href', /intent=vote/)
    await expect(page.getByTestId('vouch-link-form')).toHaveCount(0)

    await page.getByTestId('web-search-tab-community').click()
    await expect(page).toHaveURL(url => url.searchParams.get('scope') === 'community')
    await expect(item.getByTestId('link-endorsements')).toBeVisible()
    await expect(item).not.toContainText(voucher.username!)

    await page.getByTestId('web-search-tab-following').click()
    await expect(page.getByTestId('web-search-following-login')).toHaveAttribute(
      'href',
      /intent=follow/,
    )
    await page.getByTestId('web-search-tab-web').click()
    await expect(page).toHaveURL(url => !url.searchParams.has('scope'))
  })

  test('sorts followed links by most vouched and keeps the order on Community', async ({
    page,
  }) => {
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
})

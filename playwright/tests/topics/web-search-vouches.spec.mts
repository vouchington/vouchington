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
  return { host, voucher }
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

    const form = page.getByTestId('vouch-link-form')
    await form.getByTestId('vouch-link-input').fill(`${host}/page`)
    await form.getByTestId('vouch-link-submit').click()
    await expect(form.getByTestId('vouch-link-input')).toHaveValue('')

    const main = page.getByRole('main')
    await main.getByTestId('client-search-input').fill(`site:${host}`)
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

  test('sends signed-out visitors to sign in', async ({ page }) => {
    const { host, voucher } = await insertVouchedLink()
    await navigateTo(page, '/web-search')
    const main = page.getByRole('main')
    // The unique site keeps this read clear of results another test cached.
    await main.getByTestId('client-search-input').fill(`site:${host}`)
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
})

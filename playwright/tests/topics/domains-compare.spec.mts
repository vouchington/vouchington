import { navigateTo, waitForBelowFoldHydration } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts, type Page } from '../../helpers/test.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import { insertTestUrlHostname } from '../../../backend/test-helpers/index.mts'

async function selectCompareHostname(page: Page, hostname: string) {
  const hostnameInput = page.getByRole('combobox', { name: 'Add hostname to comparison' })
  const hostnameSearch = page.waitForResponse(
    response =>
      response.url().includes('/api/v1/hostnames') &&
      response.url().includes(hostname) &&
      response.status() === 200,
  )
  await hostnameInput.fill(hostname)
  await hostnameSearch

  const hostnameOption = page.getByRole('option', { name: hostname })
  await expect(hostnameOption).toBeVisible()
  await hostnameOption.click()
}

test.describe('Domains Compare page', () => {
  let comparedHostnameA = ''
  let comparedHostnameB = ''

  test.beforeAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    comparedHostnameA = `pw-compare-a-${randomSuffix()}.example.net`
    comparedHostnameB = `pw-compare-b-${randomSuffix()}.example.net`
    await insertTestUrlHostname({ hostname: comparedHostnameA })
    await insertTestUrlHostname({ hostname: comparedHostnameB })
  })

  test('compares two domains picked in the UI and updates when removing one', async ({ page }) => {
    await navigateTo(page, '/domains/compare')
    await expect(page.getByTestId('domains-compare-heading')).toBeVisible()
    await expect(page.getByTestId('domains-compare-empty')).toBeVisible()
    await waitForBelowFoldHydration(page)

    await selectCompareHostname(page, comparedHostnameA)
    await selectCompareHostname(page, comparedHostnameB)

    const chipA = page.getByRole('button', { name: `${comparedHostnameA} ×` })
    const chipB = page.getByRole('button', { name: `${comparedHostnameB} ×` })
    await expect(chipA).toBeVisible()
    await expect(chipB).toBeVisible()

    await page.getByRole('button', { name: 'Compare hostnames' }).click()
    await expect(page).toHaveURL(
      `/domains/compare?hostnames=${encodeURIComponent(`${comparedHostnameA},${comparedHostnameB}`)}`,
    )
    await expect(page.getByTestId('domains-compare-empty')).toBeHidden()
    await expect(page.getByRole('link', { name: comparedHostnameA })).toBeVisible()
    await expect(page.getByRole('link', { name: comparedHostnameB })).toBeVisible()
    await expect(page.getByTestId('domain-trust-badge-show-details')).toHaveCount(2)

    await chipB.click()
    await page.getByRole('button', { name: 'Compare hostnames' }).click()
    await expect(page).toHaveURL(
      `/domains/compare?hostnames=${encodeURIComponent(comparedHostnameA)}`,
    )
    await expect(page.getByTestId('domain-trust-badge-show-details')).toHaveCount(1)
  })

  test('empty state breadcrumbs and browse link navigate to /domains', async ({ page }) => {
    await navigateTo(page, '/domains/compare')

    await expect(page.getByTestId('domains-compare-heading')).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'breadcrumb' })).toBeVisible()
    await expect(page.getByTestId('domains-compare-empty')).toBeVisible()

    const browseLink = page.getByTestId('domains-compare-browse-link')
    await expect(browseLink).toBeVisible()
    await expect(browseLink).toHaveAttribute('href', '/domains')

    await browseLink.click()
    await expect(page).toHaveURL('/domains')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  })
})

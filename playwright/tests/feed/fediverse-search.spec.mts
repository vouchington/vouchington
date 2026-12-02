import { expect, test } from '../../helpers/test.mts'
import { navigateTo } from 'vouchington-tooling/playwright'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { setFeatureFlags } from '../../helpers/feature-flags.mts'

test.describe('Fediverse search', () => {
  test.use({ storageState: AUTH_STATE })

  test('submits a search on /fediverse and switches provider filter', async ({ page }) => {
    await setFeatureFlags(page, { fediverse: true })
    await navigateTo(page, '/fediverse')

    await expect(
      page.getByTestId('page-content-wrapper').getByRole('heading', { name: 'Fediverse' }),
    ).toBeVisible()

    const searchBox = page.getByRole('searchbox', { name: 'Search Fediverse' })
    await expect(searchBox).toBeEnabled()
    await searchBox.fill('privacy')
    const submitButton = page.getByTestId('fediverse-submit')
    await expect(submitButton).toBeEnabled()
    await submitButton.click()

    await expect(page).toHaveURL(/\/fediverse\?.*q=privacy/)
    await expect(page.getByTestId('fediverse-filter-link').first()).toBeVisible()

    await page.getByTestId('fediverse-filter-link').filter({ hasText: 'PeerTube' }).click()

    await expect(page).toHaveURL(/\/fediverse\?.*provider=peertube/)
    await expect(page).toHaveURL(/q=privacy/)
  })

  test('opens /fediverse?provider=peertube from /videos PeerTube search link', async ({ page }) => {
    await setFeatureFlags(page, { fediverse: true })
    await navigateTo(page, '/videos')

    const peertubeLink = page.getByTestId('videos-search-peertube')
    await expect(peertubeLink).toBeVisible()
    await peertubeLink.click()

    await expect(page).toHaveURL('/fediverse?provider=peertube')
    await expect(page.getByRole('heading', { name: 'Fediverse' })).toBeVisible()
  })

  test('displays Fediverse results group in command search', async ({ page }) => {
    await setFeatureFlags(page, { fediverse: true })
    await page.route('**/api/v1/fediverse/search*', route =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          buckets: [
            {
              provider: 'peertube',
              status: 'ok',
              items: [
                {
                  provider: 'peertube',
                  result_type: 'video',
                  source_hostname: 'video.example.org',
                  external_url: 'https://video.example.org/w/playwright-demo',
                  title: 'Playwright Fediverse Demo Video',
                  summary: 'Sample PeerTube video result',
                  author_name: 'Demo Channel',
                  author_url: 'https://video.example.org/c/demo',
                  published_at: null,
                },
              ],
            },
          ],
        }),
      }),
    )

    await navigateTo(page, '/fediverse')

    const navbarSearchButton = page.getByTestId('navbar-search-button')
    await expect(navbarSearchButton).toBeEnabled()
    await navbarSearchButton.click()
    const fediverseTab = page.getByTestId('search-tab-fediverse')
    await expect(fediverseTab).toBeEnabled()
    await fediverseTab.click()
    const searchInput = page.getByTestId('search-input')
    await expect(searchInput).toBeEnabled()
    await searchInput.pressSequentially('peertube')

    const fediverseGroup = page.getByTestId('search-group-fediverse')
    await expect(fediverseGroup).toBeVisible()
    await expect(fediverseGroup).toContainText('Playwright Fediverse Demo Video')
  })
})

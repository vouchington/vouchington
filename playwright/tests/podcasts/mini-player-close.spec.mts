import { test, expect } from '../../helpers/test.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { PLAYWRIGHT_PODCAST_TOPIC_SLUG as topicSlug } from '../../../backend/test-helpers/playwright-seed-podcasts.mts'

test.describe('Podcast mini-player close', () => {
  test.use({ storageState: AUTH_STATE })

  test('keeps the player and cookie choices clickable together', async ({ page }) => {
    await page.addInitScript(() => localStorage.removeItem('cookie-consent'))
    // The seeded episode enclosure points to an example.com hostname that does not resolve.
    await page.route(/\.example\.com\/.*\.mp3$/, route =>
      route.fulfill({ status: 200, contentType: 'audio/mpeg', body: '' }),
    )

    await navigateTo(page, `/source/${topicSlug}/latest`)

    await page.getByTestId('podcast-episode-player').first().getByRole('button').click()
    await expect(page.getByTestId('podcast-mini-player')).toBeVisible()

    const consent = page.getByTestId('cookie-consent-essential-only-button')
    await consent.click({ trial: true })
    await page.getByTestId('podcast-mini-player-close').click()
    await expect(page.getByTestId('podcast-mini-player')).toBeHidden()
    await consent.click()
    await expect(page.getByTestId('cookie-consent-banner')).toBeHidden()
  })
})

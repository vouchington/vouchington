import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import { navigateTo } from '../../helpers/hydration.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { insertTestPodcastShow } from '../../helpers/insert-test-podcast.mts'

test.describe('Podcast mini-player close', () => {
  test.use({ storageState: AUTH_STATE })

  let topicSlug: string

  test.beforeAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    const podcast = await insertTestPodcastShow(randomSuffix())
    topicSlug = podcast.topicSlug
  })

  test('closes podcast mini-player when clicking close button', async ({ page }) => {
    // The seeded episode enclosure points to an example.com hostname that does not resolve.
    await page.route(/\.example\.com\/.*\.mp3$/, route =>
      route.fulfill({ status: 200, contentType: 'audio/mpeg', body: '' }),
    )

    await navigateTo(page, `/source/${topicSlug}/latest`)

    await page.getByTestId('podcast-episode-player').first().getByRole('button').click()
    await expect(page.getByTestId('podcast-mini-player')).toBeVisible()

    await page.getByTestId('podcast-mini-player-close').click()
    await expect(page.getByTestId('podcast-mini-player')).toBeHidden()
  })
})

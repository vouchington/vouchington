import { randomSuffix } from '@vouchington/playwright'
import { ADMIN_AUTH_STATE } from '../../helpers/auth-state.mts'
import { navigateTo, waitForBelowFoldHydration } from '../../helpers/hydration.mts'
import { insertTestRssFeed } from '../../helpers/insert-test-rss-feed.mts'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import { expect, test } from '../../helpers/test.mts'

test.use({ storageState: ADMIN_AUTH_STATE, locale: 'es', viewport: { width: 390, height: 844 } })

test('source settings confirm a pending change in Spanish and block competing edits', async ({
  page,
}) => {
  const suffix = randomSuffix()
  const topic = await insertTestTopic(`Noticias ${suffix}`, `noticias-${suffix}`, 'rss_feed')
  const feed = await insertTestRssFeed(topic.id, `noticias-${suffix}`)
  await navigateTo(page, `/source/${topic.id}/settings/source`)
  const disable = page.getByTestId('feed-disable')
  await disable.scrollIntoViewIfNeeded()
  await waitForBelowFoldHydration(page)
  await expect(disable).toHaveText('Deshabilitar')
  const release = Promise.withResolvers<void>()
  await page.route(`**/api/v1/rss-feeds/${feed.id}`, async route => {
    if (route.request().method() !== 'PATCH') return route.continue()
    const response = await route.fetch()
    await release.promise
    await route.fulfill({ response })
  })
  try {
    await disable.click()
    await expect(disable).toBeDisabled()
    await expect(disable).toHaveAttribute('aria-busy', 'true')
    await expect(page.getByTestId('feed-hide-discovery')).toBeDisabled()
    await expect(page.getByTestId('feed-delete')).toBeDisabled()
  } finally {
    release.resolve()
  }
  await expect(
    page.locator('[data-sonner-toast]').filter({ hasText: 'Fuente deshabilitada' }),
  ).toBeVisible()
  await expect(page.getByTestId('feed-enable')).toBeEnabled()
  await expect(page.getByTestId('feed-hide-discovery')).toBeEnabled()
})

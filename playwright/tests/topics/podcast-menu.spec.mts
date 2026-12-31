import { expect, test } from '../../helpers/test.mts'
import { navigateTo, reloadPage } from '../../helpers/hydration.mts'

test.use({
  userAgent:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
})

test('copy the podcast feed and remember the last app', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await navigateTo(page, '/source/playwright-podcast-show/latest')
  const menu = page.getByRole('button', { name: 'Open in…' })
  await menu.click()
  await page.getByRole('menuitem', { name: 'Copy RSS link' }).click()
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe('https://podcast-pw.example.com/podcast.xml')
  await menu.click()
  await page.getByRole('menuitem', { name: 'Pocket Casts' }).click()
  await reloadPage(page)
  await menu.click()
  await expect(page.getByRole('menuitem').first()).toHaveText('Pocket Casts')
})

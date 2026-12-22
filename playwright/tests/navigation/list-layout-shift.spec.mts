import { expect, test } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { expectStableLayout } from '../../helpers/layout-shift.mts'

for (const [title, path, marker] of [
  ['signed-in list layout shift on /news', '/news', 'news-item-card'],
  ['signed-in list layout shift on /posts', '/posts', 'post-card-root'],
  ['signed-in list layout shift on /topics', '/topics', 'topic-card'],
  [
    'signed-in list layout shift on /feed/posts',
    '/feed/posts',
    'feed-post-list-page-any-browse-topics',
  ],
] as const) {
  test(title, async ({ page }) => {
    await withCleanUser(page)
    const session = await page.context().newCDPSession(page)
    await session.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    await navigateTo(page, path)
    await page.waitForLoadState('load')
    await expect(page.getByTestId(marker).first()).toBeVisible()
    await expectStableLayout(page)
  })
}

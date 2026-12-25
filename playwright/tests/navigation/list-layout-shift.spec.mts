import { expect, test } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { expectStableLayout } from '../../helpers/layout-shift.mts'
import { insertTestCommunity } from '../../../backend/test-helpers/index.mts'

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

// A member's cards stream in after the guide, and a page with none to show drops the section.
test('signed-in layout shift on an explore page', async ({ page }) => {
  await withCleanUser(page)
  const session = await page.context().newCDPSession(page)
  await session.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  await navigateTo(page, '/explore/ai')
  await page.waitForLoadState('load')
  await expect(page.getByRole('heading', { name: 'AI tools', level: 1 })).toBeVisible()
  await expectStableLayout(page)
})

test('signed-in layout shift on an explore page with cards', async ({ page }) => {
  const user = await withCleanUser(page)
  const suffix = crypto.randomUUID()
  await insertTestCommunity({
    name: `Layout Shift ${suffix}`,
    slug: `layout-shift-${suffix}`,
    createdById: user.id,
  })
  const session = await page.context().newCDPSession(page)
  await session.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  // Direct navigation measures layout shift on this specific page right after seeding its cards.
  await navigateTo(page, '/explore/communities')
  await page.waitForLoadState('load')
  await expect(page.getByTestId('landing-cards')).toBeVisible()
  await expectStableLayout(page)
})

// Below 768 px the app shell re-renders once it knows it is on a phone. That must not throw away the
// server-rendered cards that are still waiting to hydrate.
test('signed-in list layout shift on /news at phone width', async ({ page }) => {
  await withCleanUser(page)
  await page.setViewportSize({ width: 390, height: 844 })
  const session = await page.context().newCDPSession(page)
  await session.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  await navigateTo(page, '/news')
  await page.waitForLoadState('load')
  await expect(page.getByTestId('news-item-card').first()).toBeVisible()
  await expectStableLayout(page)
})

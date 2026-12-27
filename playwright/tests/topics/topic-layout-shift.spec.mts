import { expectStableLayout } from '@vouchington/playwright'
import { expect, test, type Page } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { navigateTo } from '../../helpers/hydration.mts'

async function openTopic(page: Page, path: string) {
  await withCleanUser(page)
  const session = await page.context().newCDPSession(page)
  await session.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  await navigateTo(page, path)
  await page.waitForLoadState('load')
  await expect(page.getByTestId('entity-menubar-nav')).toBeVisible()
}

test('signed-in topic layout shift with no posts', async ({ page }) => {
  await openTopic(page, '/topic/groceries/posts')
  await expect(page.getByText('No posts found', { exact: true })).toBeVisible()
  await expectStableLayout(page, test.info())
})

test('signed-in card layout shift with reviews', async ({ page }) => {
  await openTopic(page, '/card/chase-sapphire-preferred/reviews')
  await expect(page.getByTestId('post-card-root').first()).toBeVisible()
  await expectStableLayout(page, test.info())
})

test('signed-in source layout shift with podcast details', async ({ page }) => {
  await openTopic(page, '/source/playwright-podcast-show/latest')
  await expect(page.getByTestId('follow-source-button')).toBeVisible()
  await expect(page.getByTestId('news-item-card').first()).toBeVisible()
  await expect(page.getByTestId('podcast-source-author')).toBeVisible()
  await expectStableLayout(page, test.info())
})

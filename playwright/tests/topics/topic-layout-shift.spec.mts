import { expect, test } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { navigateTo } from '../../helpers/hydration.mts'

import type { Page } from '@playwright/test'

async function openTopic(page: Page, path: string) {
  await withCleanUser(page)
  const session = await page.context().newCDPSession(page)
  await session.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  await navigateTo(page, path)
  await page.waitForLoadState('load')
  await expect(page.getByTestId('entity-menubar-nav')).toBeVisible()
}

async function expectStableLayout(page: Page) {
  const shifts = await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise<void>(resolve => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    })
    if (!PerformanceObserver.supportedEntryTypes.includes('layout-shift'))
      throw new Error('Layout shift measurement is unavailable')
    const observer = new PerformanceObserver(() => {})
    observer.observe({ type: 'layout-shift', buffered: true })
    const entries = observer.takeRecords()
    observer.disconnect()
    return entries.flatMap(entry => {
      const { hadRecentInput, value, sources } = entry as PerformanceEntry & {
        hadRecentInput: boolean
        value: number
        sources: {
          node: Node | null
          previousRect: DOMRectReadOnly
          currentRect: DOMRectReadOnly
        }[]
      }
      if (hadRecentInput) return []
      return [
        {
          value,
          sources: sources.map(({ node, previousRect, currentRect }) => ({
            element: node instanceof Element ? node.outerHTML.slice(0, 130) : node?.nodeName,
            from: [previousRect.x, previousRect.y],
            to: [currentRect.x, currentRect.y],
          })),
        },
      ]
    })
  })
  const total = shifts.reduce((sum, shift) => sum + shift.value, 0)

  await test.info().attach('layout shifts', {
    body: JSON.stringify({ total, shifts }),
    contentType: 'application/json',
  })
  expect(total, JSON.stringify(shifts)).toBeLessThan(0.01)
}

test('signed-in topic layout shift with no posts', async ({ page }) => {
  await openTopic(page, '/topic/groceries/posts')
  await expect(page.getByText('No posts found', { exact: true })).toBeVisible()
  await expectStableLayout(page)
})

test('signed-in card layout shift with reviews', async ({ page }) => {
  await openTopic(page, '/card/chase-sapphire-preferred/reviews')
  await expect(page.getByTestId('post-card-root').first()).toBeVisible()
  await expectStableLayout(page)
})

test('signed-in source layout shift with podcast details', async ({ page }) => {
  await openTopic(page, '/source/playwright-podcast-show/latest')
  await expect(page.getByTestId('follow-source-button')).toBeVisible()
  await expect(page.getByTestId('news-item-card').first()).toBeVisible()
  await expect(page.getByTestId('podcast-source-author')).toBeVisible()
  await expectStableLayout(page)
})

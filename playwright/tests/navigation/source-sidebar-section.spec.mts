import type { Page } from '@playwright/test'
import { randomSuffix } from 'vouchington-tooling/playwright'
import { insertTestRssFeed } from '../../../backend/test-helpers/entities/rss-feeds.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import { expectStableLayout } from '../../helpers/layout-shift.mts'
import { cleanupTestRssFeedFixture } from '../../helpers/rss-article-fixture.mts'
import { expect, test } from '../../helpers/test.mts'

const CASES = [
  {
    signedInTitle: 'signed-in podcast source renders the Podcasts sidebar from the first paint',
    signedOutTitle: 'signed-out podcast source renders the Podcasts sidebar from the first paint',
    feedType: 'podcast',
    label: 'Podcasts',
    item: 'sidebar-nav-all-podcasts',
  },
  {
    signedInTitle: 'signed-in video source renders the Videos sidebar from the first paint',
    signedOutTitle: 'signed-out video source renders the Videos sidebar from the first paint',
    feedType: 'video',
    label: 'Videos',
    item: 'sidebar-nav-all-channels',
  },
  {
    signedInTitle: 'signed-in news source renders the News sidebar from the first paint',
    signedOutTitle: 'signed-out news source renders the News sidebar from the first paint',
    feedType: 'article',
    label: 'News',
    item: 'sidebar-nav-all-news-sources',
  },
] as const

/** The section the served HTML names, before any script runs. */
async function servedSidebar(page: Page, path: string) {
  const response = await page.request.get(path)
  expect(response.status()).toBe(200)
  return page.evaluate(
    html => {
      const served = new DOMParser().parseFromString(html, 'text/html')
      return {
        items: [...served.querySelectorAll('[data-pw^="sidebar-nav-"]')].map(node =>
          node.getAttribute('data-pw'),
        ),
        switchers: [...served.querySelectorAll('[data-pw="intent-switcher-trigger"]')].map(node =>
          node.textContent?.trim(),
        ),
      }
    },
    await response.text(),
  )
}

/** Records every position the sidebar footer is painted at. */
async function recordFooterPositions(page: Page) {
  let positions: readonly number[] = []
  await page.exposeFunction('recordFooterTop', (top: number) => {
    positions = [...positions, top]
  })
  await page.addInitScript(() => {
    const { recordFooterTop } = window as unknown as { recordFooterTop: (top: number) => void }
    let last: number | undefined
    const sample = () => {
      const footer = document.querySelector('[data-pw="sidebar-site-footer"]')
      if (footer?.getClientRects().length) {
        const top = Math.round(footer.getBoundingClientRect().top)
        if (top !== last) recordFooterTop((last = top))
      }
      requestAnimationFrame(sample)
    }
    requestAnimationFrame(sample)
  })
  return () => positions
}

async function assertSourceSidebar(
  page: Page,
  { feedType, label, item }: (typeof CASES)[number],
  signedIn: boolean,
) {
  const suffix = randomSuffix()
  const slug = `pw-sidebar-source-${suffix}`
  const topic = await insertTestTopic(`PW Sidebar ${suffix}`, slug, 'rss_feed')
  const feedId = await insertTestRssFeed({
    topicId: topic.id,
    title: `PW Sidebar ${suffix}`,
    feedType,
  })
  const path = `/source/${slug}/latest`
  try {
    if (signedIn) await withCleanUser(page)
    await page.setViewportSize({ width: 1280, height: 800 })
    const footerPositions = await recordFooterPositions(page)
    const session = await page.context().newCDPSession(page)
    await session.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    await navigateTo(page, path)
    await page.waitForLoadState('load')
    // The source's header hydrates with the page, after which the sidebar no longer changes.
    await expect(
      page.getByTestId(signedIn ? 'follow-source-button' : 'signed-out-follow-link').first(),
    ).toBeVisible()
    await expect(page.getByTestId(item)).toBeVisible()

    const served = await servedSidebar(page, path)
    expect(served.items).toContain(item)
    expect(served.items).not.toContain('sidebar-nav-sources')
    expect(served.switchers.length).toBeGreaterThan(0)
    expect(served.switchers.every(text => text?.includes(label))).toBe(true)

    await expectStableLayout(page)
    expect(footerPositions()).toHaveLength(1)
  } finally {
    await cleanupTestRssFeedFixture({ feedId, errorContext: 'source sidebar section' })
  }
}

for (const source of CASES) {
  test(source.signedInTitle, async ({ page }) => {
    await assertSourceSidebar(page, source, true)
  })

  test(source.signedOutTitle, async ({ page }) => {
    await assertSourceSidebar(page, source, false)
  })
}

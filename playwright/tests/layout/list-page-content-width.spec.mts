/**
 * Tests that list pages fill the full 1200px column when both the left sidebar
 * and the right aside are collapsed. Previously PostListPage and TopicListPage
 * wrapped content in max-w-4xl (~896px), making content appear narrower than
 * the navbar when the aside was toggled closed.
 */
import { expect, test } from '../../helpers/test.mts'
import {
  WIDE_VIEWPORT,
  collapseAside,
  collapseSidebar,
  getNavbarBox,
} from '../../helpers/layout-collapse.mts'
import { navigateTo } from 'vouchington-tooling/playwright'

test.describe(
  'List page content width matches header when columns collapsed',
  { tag: '@smoke' },
  () => {
    const TOLERANCE_PX = 16

    // Representative subset of PostListPage routes (also covers /stories, /reviews, /data-points
    // which share the same PostListPage component and are not exhaustively listed here)
    const postListPages = [
      { path: '/discussions', title: '/discussions content wrapper spans the full 1200px column' },
      { path: '/posts', title: '/posts content wrapper spans the full 1200px column' },
      { path: '/stories', title: '/stories content wrapper spans the full 1200px column' },
      { path: '/reviews', title: '/reviews content wrapper spans the full 1200px column' },
      { path: '/data-points', title: '/data-points content wrapper spans the full 1200px column' },
    ]

    // Representative subset of TopicListPage routes (also covers /cards, /rewards-programs,
    // /referral-programs, /spending-categories which share the same component).
    // /sources uses PageWithAside directly (no TopicListPage) but is included as a no-aside variant.
    const topicListPages = [
      { path: '/topics', title: '/topics content wrapper spans the full 1200px column' },
      { path: '/sources', title: '/sources content wrapper spans the full 1200px column' },
    ]

    for (const { path, title } of [...postListPages, ...topicListPages]) {
      test(title, async ({ page }) => {
        await page.setViewportSize(WIDE_VIEWPORT)
        await navigateTo(page, path)

        await collapseSidebar(page)
        await collapseAside(page)

        const contentWrapper = page.getByTestId('page-content-wrapper')
        const wrapperBox = await contentWrapper.boundingBox()
        expect(wrapperBox).not.toBeNull()

        const navBox = await getNavbarBox(page)

        expect(Math.abs(wrapperBox!.width - navBox.width)).toBeLessThanOrEqual(TOLERANCE_PX)
        expect(Math.abs(wrapperBox!.x - navBox.x)).toBeLessThanOrEqual(TOLERANCE_PX)
      })
    }

    test('discussions and news have the same content width when both columns are collapsed', async ({
      page,
    }) => {
      await page.setViewportSize(WIDE_VIEWPORT)

      await navigateTo(page, '/discussions')
      await collapseSidebar(page)
      await collapseAside(page)
      const discussionsBox = await page.getByTestId('page-content-wrapper').boundingBox()
      expect(discussionsBox).not.toBeNull()

      const navbar = page.getByTestId('navbar')
      await navbar.getByTestId('intent-switcher-trigger').click()
      await page.getByTestId('intent-switcher-item-news').click()
      await expect(page).toHaveURL('/news')
      await expect(page.getByTestId('browse-page-heading')).toBeVisible()
      await collapseAside(page)
      const newsBox = await page.getByTestId('page-content-wrapper').boundingBox()
      expect(newsBox).not.toBeNull()

      expect(Math.abs(discussionsBox!.width - newsBox!.width)).toBeLessThanOrEqual(TOLERANCE_PX)
    })

    test('topics and news have the same content width when both columns are collapsed', async ({
      page,
    }) => {
      await page.setViewportSize(WIDE_VIEWPORT)

      await navigateTo(page, '/topics')
      await collapseSidebar(page)
      await collapseAside(page)
      const topicsBox = await page.getByTestId('page-content-wrapper').boundingBox()
      expect(topicsBox).not.toBeNull()

      const navbar = page.getByTestId('navbar')
      await navbar.getByTestId('intent-switcher-trigger').click()
      await page.getByTestId('intent-switcher-item-news').click()
      await expect(page).toHaveURL('/news')
      await expect(page.getByTestId('browse-page-heading')).toBeVisible()
      await collapseAside(page)
      const newsBox = await page.getByTestId('page-content-wrapper').boundingBox()
      expect(newsBox).not.toBeNull()

      expect(Math.abs(topicsBox!.width - newsBox!.width)).toBeLessThanOrEqual(TOLERANCE_PX)
    })
  },
)

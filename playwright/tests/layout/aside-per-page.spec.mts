import { expect, test } from '../../helpers/test.mts'
import { apiRequest } from '../../helpers/api-request.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { navigateTo, randomSuffix } from 'vouchington-tooling/playwright'
import { withCleanUser } from '../../helpers/auth.mts'
import { followTopicById, insertTestCommunity } from '../../../backend/test-helpers/index.mts'

const LG_VIEWPORT = { width: 1024, height: 768 }
const CHASE_TOPIC_ID = '019c64e6-f710-74cb-b36d-130af8ff1067'

test.describe('Per-page aside content — logged out', () => {
  test(
    '/discussions (post listing) has About Voucha aside and no embedded login form',
    { tag: '@smoke' },
    async ({ page }) => {
      await page.setViewportSize(LG_VIEWPORT)
      await navigateTo(page, '/discussions')

      const aside = page.locator('main aside')
      await expect(aside.getByTestId('aside-accordion-about-voucha-trigger')).toBeVisible()
      // Verify the aside has no embedded login form
      await expect(aside.getByTestId('login-email-input')).toBeHidden()
    },
  )

  test(
    '/discussions (post listing) shows TrendingTopicsAside when data exists',
    { tag: '@smoke' },
    async ({ page }) => {
      await page.setViewportSize(LG_VIEWPORT)
      await navigateTo(page, '/discussions')

      const aside = page.locator('main aside')
      const trendingHeading = aside.getByTestId('trending-topics-aside-heading')

      await expect(
        trendingHeading,
        'seeded current-window trending topics should be visible',
      ).toBeVisible()
    },
  )

  test('/plans (marketing) has About Voucha accordion', async ({ page }) => {
    await page.setViewportSize(LG_VIEWPORT)
    await navigateTo(page, '/plans')

    const aside = page.locator('main aside')
    const trigger = aside.getByTestId('aside-accordion-about-voucha-trigger')
    await expect(trigger).toBeVisible()
    await expect(trigger).toBeEnabled()
    await expect(trigger).toHaveAttribute('aria-expanded', 'true')
    await trigger.click()
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await trigger.click()
    await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  })
})

test.describe('Per-page aside content — logged in', () => {
  test.use({ storageState: AUTH_STATE })

  test('/feed/posts (feed) has ConnectSocialAside', { tag: '@smoke' }, async ({ page }) => {
    await page.setViewportSize(LG_VIEWPORT)
    await navigateTo(page, '/feed/posts')

    // Clear dismissal to ensure the aside is visible
    await page.evaluate(() => localStorage.removeItem('aside-connect-social'))
    await page.reload()

    const aside = page.locator('main aside')
    await expect(aside.getByTestId('connect-social-aside-content-heading')).toBeVisible()
  })

  test('/my/profile (settings) has About Voucha accordion', async ({ page }) => {
    await page.setViewportSize(LG_VIEWPORT)
    await navigateTo(page, '/my/profile')

    const aside = page.locator('main aside')
    // AboutVouchaAside is always present in the (my) layout
    const trigger = aside.getByTestId('aside-accordion-about-voucha-trigger')
    await expect(trigger).toBeVisible()
    await expect(trigger).toBeEnabled()
    await expect(trigger).toHaveAttribute('aria-expanded', 'true')
    await trigger.click()
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await trigger.click()
    await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  })

  test(
    '/my/profile (settings) shows ConnectSocialAside when accounts not linked',
    { tag: '@smoke' },
    async ({ page }) => {
      await page.setViewportSize(LG_VIEWPORT)
      await navigateTo(page, '/my/profile')

      // Clear dismissal so ConnectSocialAside is visible if applicable
      await page.evaluate(() => localStorage.removeItem('aside-connect-social'))
      await page.reload()

      const aside = page.locator('main aside')
      const connectHeading = aside.getByTestId('connect-social-aside-content-heading')

      await expect(
        connectHeading,
        'test user should have fewer than 3 connected OAuth accounts',
      ).toBeVisible()
    },
  )
})

test.describe('Per-page aside content — fresh user', () => {
  test('/feed/posts (feed) has Popular Communities rail (not Your Communities) for users without memberships', async ({
    page,
  }) => {
    await page.setViewportSize(LG_VIEWPORT)
    await withCleanUser(page)
    await navigateTo(page, '/feed/posts')

    const aside = page.locator('main aside')
    const communities = aside.getByTestId('aside-accordion-communities')
    const trigger = aside.getByTestId('aside-accordion-communities-trigger')

    await expect(communities).toBeVisible()
    await expect(
      trigger,
      'communities accordion visible for user with no memberships',
    ).toBeVisible()
    await expect(trigger).toContainText('Popular Communities')
    await expect(trigger).not.toContainText('Your Communities')
    await expect(trigger).toHaveAttribute('aria-expanded', 'true')

    const browseLink = aside.getByTestId('popular-communities-browse-link')
    await expect(browseLink).toBeVisible()
    await browseLink.click()
    await expect(page).toHaveURL('/communities')
    await expect(page.getByTestId('communities-page-heading')).toBeVisible()
  })

  test(
    '/feed/news rail is titled Popular Communities before joining and hides once the viewer joins a community',
    { tag: '@smoke' },
    async ({ page }) => {
      await page.setViewportSize(LG_VIEWPORT)
      const freshUser = await withCleanUser(page)
      await navigateTo(page, '/feed/news')

      const aside = page.locator('main aside')
      const trigger = aside.getByTestId('aside-accordion-communities-trigger')
      await expect(trigger).toBeVisible()
      await expect(trigger).toContainText('Popular Communities')
      await expect(trigger).not.toContainText('Your Communities')

      const suffix = randomSuffix()
      const slug = `pw-feed-rail-${suffix}`
      await insertTestCommunity({
        name: `Feed Rail Joined ${suffix}`,
        slug,
        createdById: freshUser.id,
      })

      // Join through the API so the backend invalidates the user's membership cache.
      const joinResponse = await apiRequest(page, 'POST', `/api/v1/communities/${slug}/members`)
      expect(joinResponse.status()).toBe(201)

      await page.reload()
      await expect(aside.getByTestId('aside-accordion-communities')).toHaveCount(0)
    },
  )

  test('/topics recommends American Express Gold to a user following Chase Sapphire Preferred', async ({
    page,
  }) => {
    await page.setViewportSize(LG_VIEWPORT)
    const freshUser = await withCleanUser(page)
    await followTopicById(freshUser.id, CHASE_TOPIC_ID)
    await navigateTo(page, '/topics')

    const aside = page.locator('main aside')
    await expect(aside.getByTestId('recommended-topics-aside-heading')).toBeVisible()
    await expect(
      aside.locator('a').filter({ hasText: 'American Express Gold' }).first(),
    ).toBeVisible()
    const dismissedLink = aside.getByTestId('recommended-topics-aside-dismissed-link')
    await expect(dismissedLink).toHaveAttribute('href', '/my/topics/dismissed-recommendations')
    await dismissedLink.click()
    await expect(page).toHaveURL('/my/topics/dismissed-recommendations')
    await expect(page.getByTestId('my-topics-dismissed-recommendations-page')).toBeVisible()
  })
})

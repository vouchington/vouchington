import { expect, protectPlaywrightHookTimeouts, test } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { setFeatureFlags } from '../../helpers/feature-flags.mts'
import { insertTestRssFeed } from '../../helpers/insert-test-rss-feed.mts'
import { insertTestTopic as insertTestSourceTopic } from '../../helpers/insert-test-topic.mts'
import { navigateTo, randomSuffix } from 'vouchington-tooling/playwright'
import { insertTestTopic } from '../../../backend/test-helpers/entities/topics.mts'
import { setTopicHostnameLink } from '../../../backend/services/topics/hostname-link.mts'
import { TEST_USER_ID } from '../../../integration-tests/web/helpers/constants.mts'

const SEEDED_DISCUSSION_ID = '019c64e6-f720-7001-a001-000000000001'

let topicId: string
let feedHostname: string
let feedUrl: string

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  const suffix = randomSuffix()
  topicId = await insertTestTopic({
    name: `PW Foundation Topic ${suffix}`,
    slug: `pw-foundation-topic-${suffix}`,
    createdById: TEST_USER_ID,
  })
  const sourceTopic = await insertTestSourceTopic(
    `PW Foundation Source ${suffix}`,
    `pw-foundation-source-${suffix}`,
    'rss_feed',
  )
  const feed = await insertTestRssFeed(sourceTopic.id, `pw-foundation-${suffix}`)
  await setTopicHostnameLink(sourceTopic.id, feed.hostnameId)
  feedHostname = feed.hostname
  feedUrl = `https://${feed.hostname}/feed.xml`
})

test.describe('Signed-out foundation test ids', () => {
  test('home page exposes the get started call to action', async ({ page }) => {
    await navigateTo(page, '/')
    const getStartedCta = page.getByTestId('home-page-cta-get-started')
    await expect(getStartedCta).toBeVisible()
    await getStartedCta.click()
    await expect(page).toHaveURL('/login')
    await expect(page.getByTestId('login-form-heading')).toBeVisible()
  })

  test('videos page exposes the PeerTube search action', { tag: '@smoke' }, async ({ page }) => {
    await setFeatureFlags(page, { fediverse: true })
    await navigateTo(page, '/videos')
    await expect(page.getByTestId('videos-search-peertube')).toBeVisible()
  })

  test('referral visitors see the sign up aside on topic pages', async ({ page }) => {
    // ast-grep-ignore: playwright-no-query-string-navigation -- external ?referrer= deep link is the feature under test; ReferralCtaAside only renders for signed-out visitors arriving with a ?referrer query parameter
    await navigateTo(page, `/topic/${topicId}/posts?referrer=tests`)
    const aside = page.locator('main aside')
    const referralLink = aside.getByTestId('referral-cta-aside-link').first()
    const dismissButton = aside.getByTestId('referral-cta-aside-dismiss')
    await expect(referralLink).toBeVisible()
    await expect(dismissButton).toBeEnabled()
    await dismissButton.click()
    await expect(referralLink).toBeHidden()
  })

  test('domain overview exposes the source and url links', { tag: '@smoke' }, async ({ page }) => {
    await navigateTo(page, `/domain/${feedHostname}`)
    await expect(page.getByTestId('domain-rss-feed-url').first()).toBeAttached()
    await expect(page.getByTestId('domain-url-link').first()).toBeAttached()
  })
})

test.describe('Signed-in foundation test ids', () => {
  test.use({ storageState: AUTH_STATE })

  test('url detail exposes the source link', { tag: '@smoke' }, async ({ page }) => {
    await navigateTo(page, `/url/${encodeURIComponent(feedUrl)}`)
    await expect(page.getByTestId('url-page-source-link')).toBeAttached()
  })

  test('post detail asides invite readers to contribute', async ({ page }) => {
    await navigateTo(page, `/discussion/${SEEDED_DISCUSSION_ID}`)
    const aside = page.locator('main aside')
    const contributeItem = aside.getByTestId('contribute-cta-aside-item').first()
    await expect(contributeItem).toBeVisible()
    await contributeItem.click()
    await expect(page).toHaveURL('/reviews/create')
  })

  test(
    'subscribe stays disabled while the bookmark state loads',
    { tag: '@smoke' },
    async ({ page }) => {
      await page.route('**/api/v1/bookmarks/user/**', () => undefined)
      await navigateTo(page, '/user/test-friend', { waitUntil: 'load' })
      await expect(page.getByTestId('entity-bookmark-button-disabled').first()).toBeAttached()
    },
  )
})

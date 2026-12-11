import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import { insertTestRssFeed } from '../../helpers/insert-test-rss-feed.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'

test.describe('Source detail page', () => {
  let suffix = ''
  let topicId = ''
  let slug = ''
  let feedTitle = ''
  let feedHostname = ''

  test.beforeAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    suffix = randomSuffix()
    slug = `source-detail-${suffix}`
    const feedSuffix = `source-detail-${suffix}`
    const topic = await insertTestTopic(`Source Detail ${suffix}`, slug, 'rss_feed')
    topicId = topic.id
    const feed = await insertTestRssFeed(topic.id, feedSuffix)
    feedTitle = `Test Feed ${feedSuffix}`
    feedHostname = feed.hostname
  })

  test('anon sees header, tabs, asides, and follows domain link from sources aside', async ({
    page,
  }) => {
    await navigateTo(page, `/source/${slug}/posts`)

    await expect(page.getByTestId('topic-detail-header')).toBeVisible()
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      `Source Detail ${suffix} (News Source)`,
    )
    await expect(page.getByTestId('signed-out-follow-link').first()).toBeVisible()
    await expect(page.getByTestId('follow-source-button')).toHaveCount(0)
    await expect(page.getByTestId('follow-topic-button')).toHaveCount(0)

    const latestTab = page.getByTestId('topic-detail-tab-latest')
    await expect(page.getByTestId('topic-detail-tab-posts')).toBeVisible()
    await expect(latestTab).toBeVisible()
    await expect(latestTab).toBeEnabled()
    await latestTab.click()
    await expect(page).toHaveURL(`/source/${slug}/latest`)

    const aside = page.getByRole('complementary')
    const sourceDomainLink = aside.getByRole('link', { name: feedTitle })
    await expect(sourceDomainLink).toBeVisible()
    await expect(sourceDomainLink).toHaveAttribute('href', `/domain/${feedHostname}`)
    await expect(aside.getByTestId('topic-rss-feed-aside')).toHaveAttribute(
      'href',
      new RegExp(`/rss/posts\\?topics=${slug}`),
    )
    await expect(aside.getByTestId('topic-mute-login-link')).toHaveAttribute(
      'href',
      /\/login\?.*intent=mute/,
    )
    await expect(aside.getByTestId('topic-actions-aside-write-review')).toHaveCount(0)
    await expect(aside.getByTestId('topic-actions-aside-start-discussion')).toHaveCount(0)
    await expect(aside.getByTestId('topic-actions-aside-share-experience')).toHaveCount(0)

    await sourceDomainLink.click()
    await expect(page).toHaveURL(`/domain/${feedHostname}`)
    await expect(page.getByTestId('domain-detail-heading')).toContainText(feedHostname)
  })

  test('anon clicking Mute CTA in aside redirects to login with mute intent', async ({ page }) => {
    await navigateTo(page, `/source/${slug}/latest`)

    await expect(page.getByTestId('topic-detail-header')).toBeVisible()
    const muteLoginLink = page.getByRole('complementary').getByTestId('topic-mute-login-link')
    await expect(muteLoginLink).toBeVisible()
    await expect(muteLoginLink).toBeEnabled()
    await muteLoginLink.click()
    await expect(page).toHaveURL(/\/login\?.*intent=mute/)
  })

  test('signed-in user sees contribute links and can toggle and persist mute from aside', async ({
    page,
  }) => {
    await withCleanUser(page)
    await navigateTo(page, `/source/${slug}/latest`)

    await expect(page.getByTestId('topic-detail-header')).toBeVisible()
    await expect(page.getByTestId('follow-source-button')).toBeVisible()
    await expect(page.getByTestId('follow-topic-button')).toBeVisible()

    const aside = page.getByRole('complementary')
    await expect(aside.getByTestId('topic-rss-feed-aside')).toBeVisible()
    await expect(aside.getByTestId('topic-actions-aside-write-review')).toBeVisible()
    await expect(aside.getByTestId('topic-actions-aside-start-discussion')).toBeVisible()
    await expect(aside.getByTestId('topic-actions-aside-share-experience')).toHaveCount(0)
    await expect(aside.getByTestId('topic-mute-login-link')).toHaveCount(0)

    const muteButton = aside.getByTestId('entity-bookmark-button')
    await expect(muteButton).toBeVisible()
    await expect(muteButton).toHaveText('Mute')
    await expect(muteButton).toHaveAttribute('aria-pressed', 'false')
    await expect(muteButton).toBeEnabled()

    const muteResponse = page.waitForResponse(
      response =>
        response.url().includes(`/api/v1/bookmarks/topic/${topicId}/mute`) &&
        response.request().method() === 'PUT' &&
        response.status() < 400,
    )
    await muteButton.click()
    await muteResponse
    await expect(muteButton).toHaveAttribute('aria-pressed', 'true')
    await expect(muteButton).toHaveText('Muted')

    await reloadPage(page)
    await expect(muteButton).toHaveAttribute('aria-pressed', 'true')
    await expect(muteButton).toHaveText('Muted')
    await expect(muteButton).toBeEnabled()

    const unmuteResponse = page.waitForResponse(
      response =>
        response.url().includes(`/api/v1/bookmarks/topic/${topicId}/mute`) &&
        response.request().method() === 'DELETE' &&
        response.status() < 400,
    )
    await muteButton.click()
    await unmuteResponse
    await expect(muteButton).toHaveAttribute('aria-pressed', 'false')
    await expect(muteButton).toHaveText('Mute')

    await reloadPage(page)
    await expect(muteButton).toHaveAttribute('aria-pressed', 'false')
    await expect(muteButton).toHaveText('Mute')
  })
})

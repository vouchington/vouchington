import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import { insertTestRssFeed } from '../../helpers/insert-test-rss-feed.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import { createSiteModeratorUser, loginAsUser } from '../../helpers/auth.mts'
import { apiRequest } from '../../helpers/api-request.mts'

// Verify that site moderators have no admin controls on source (rss_feed) topic pages.
// Authorization: source management is admin-only (backend/services/rss-feeds/authorization.mts).
test.describe('Source settings tab — persona boundary', () => {
  let moderatorId: string
  let sourceTopicId: string
  let sourceTopicUrlSlug: string
  let rssFeedId: string

  test.beforeAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    const moderator = await createSiteModeratorUser()
    moderatorId = moderator.id

    const suffix = randomSuffix()
    const topic = await insertTestTopic(
      `SM Boundary Source ${suffix}`,
      `sm-boundary-source-${suffix}`,
      'rss_feed',
    )
    sourceTopicId = topic.id
    sourceTopicUrlSlug = topic.urlSlug
    const feed = await insertTestRssFeed(sourceTopicId, suffix)
    rssFeedId = feed.id
  })

  test(
    'site moderator sees no settings tab on source page and is refused on source mutation APIs',
    { tag: '@smoke' },
    async ({ page }) => {
      await loginAsUser(page, moderatorId)
      await navigateTo(page, `/${sourceTopicUrlSlug}/${sourceTopicId}`)

      await expect(page.getByTestId('topic-detail-header')).toBeVisible()
      await expect(page.getByTestId('topic-detail-tab-settings')).toBeHidden()

      const patchResponse = await apiRequest(page, 'PATCH', `/api/v1/rss-feeds/${rssFeedId}`, {
        title: 'Blocked',
      })
      expect(patchResponse.status()).toBe(403)

      const refreshResponse = await apiRequest(
        page,
        'POST',
        `/api/v1/rss-feeds/${rssFeedId}/refreshes`,
        { force: true },
      )
      expect(refreshResponse.status()).toBe(403)

      const deleteResponse = await apiRequest(page, 'DELETE', `/api/v1/rss-feeds/${rssFeedId}`)
      expect(deleteResponse.status()).toBe(403)
    },
  )

  test(
    'site moderator navigating directly to source settings is redirected',
    { tag: '@smoke' },
    async ({ page }) => {
      await loginAsUser(page, moderatorId)
      await navigateTo(page, `/source/${sourceTopicId}/settings/source`)

      await expect(page).toHaveURL('/feed/news')
      await expect(page.getByTestId('feed-title-dropdown-trigger')).toBeVisible()
      await expect(page.getByTestId('topic-settings-source')).toBeHidden()
    },
  )

  test(
    'site moderator without plus membership gets 404 on source crawls and 403 on crawls API',
    { tag: '@smoke' },
    async ({ page }) => {
      await loginAsUser(page, moderatorId)
      await navigateTo(page, `/source/${sourceTopicId}/crawls`)

      await expect(page.getByTestId('status-page-title')).toBeVisible()
      await expect(page.getByTestId('source-crawls-heading')).toBeHidden()

      const res = await apiRequest(page, 'GET', `/api/v1/rss-feeds/${rssFeedId}/crawls`)
      expect(res.status()).toBe(403)
    },
  )
})

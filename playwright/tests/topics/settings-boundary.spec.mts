import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts, type Page } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'

let topicId = ''

async function assertFollowWithoutSettingsTab(page: Page): Promise<void> {
  await expect(page.getByTestId('topic-detail-header')).toBeVisible()
  await expect(page.getByTestId('topic-detail-tab-settings')).toHaveCount(0)

  const followButton = page.getByTestId('follow-button')
  await expect(followButton).toBeEnabled()
  const followSaved = page.waitForResponse(
    response =>
      response.url().includes(`/api/v1/bookmarks/topic/${topicId}/follow`) &&
      response.request().method() === 'PUT' &&
      response.ok(),
  )
  await followButton.click()
  await followSaved
  await expect(followButton).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('topic-detail-tab-settings')).toHaveCount(0)
}

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  const suffix = randomSuffix()
  const topic = await insertTestTopic(`Settings Boundary ${suffix}`, `settings-boundary-${suffix}`)
  topicId = topic.id
})

test.describe('Topic settings boundary — regular user and site moderator', () => {
  test('regular user sees no settings tab on regular topic while interacting', async ({ page }) => {
    await withCleanUser(page)
    await navigateTo(page, `/topic/${topicId}`)
    await assertFollowWithoutSettingsTab(page)
  })

  test('site moderator sees no settings tab on regular topic while interacting', async ({
    page,
  }) => {
    await withCleanUser(page, { extraRoles: ['moderator'] })
    await navigateTo(page, `/topic/${topicId}`)
    await assertFollowWithoutSettingsTab(page)
  })

  // requireAdmin() redirects to '/', and the home page further redirects logged-in users to '/feed/news'.
  test(
    'redirects regular user from /topic/:id/settings to /feed/news',
    { tag: '@smoke' },
    async ({ page }) => {
      await withCleanUser(page)
      await navigateTo(page, `/topic/${topicId}/settings`)
      await expect(page).toHaveURL('/feed/news')
    },
  )

  test(
    'redirects site moderator from /topic/:id/settings/merge to /feed/news',
    { tag: '@smoke' },
    async ({ page }) => {
      await withCleanUser(page, { extraRoles: ['moderator'] })
      await navigateTo(page, `/topic/${topicId}/settings/merge`)
      await expect(page).toHaveURL('/feed/news')
    },
  )
})

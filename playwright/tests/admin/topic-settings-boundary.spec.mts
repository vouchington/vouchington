import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import { createSiteModeratorUser, loginAsUser, withCleanUser } from '../../helpers/auth.mts'
import { ADMIN_AUTH_STATE } from '../../helpers/auth-state.mts'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import { apiRequest } from '../../helpers/api-request.mts'

test.describe('Topic settings — persona boundary', () => {
  let topicId: string
  let sourceTopicId: string
  let moderatorId: string

  test.beforeAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    const suffix = randomSuffix()
    const [topic, source, moderator] = await Promise.all([
      insertTestTopic(`Settings Boundary Topic ${suffix}`, `settings-boundary-topic-${suffix}`),
      insertTestTopic(
        `Settings Boundary Source ${suffix}`,
        `settings-boundary-source-${suffix}`,
        'rss_feed',
      ),
      createSiteModeratorUser(),
    ])
    topicId = topic.id
    sourceTopicId = source.id
    moderatorId = moderator.id
  })

  test.describe('admin positive control', () => {
    test.use({ storageState: ADMIN_AUTH_STATE })

    test('admin updates topic settings and sees changes persist after reload', async ({ page }) => {
      const suffix = randomSuffix()
      const editTopic = await insertTestTopic(
        `Admin Edit Boundary ${suffix}`,
        `admin-edit-boundary-${suffix}`,
      )

      await navigateTo(page, `/topic/${editTopic.id}/settings/about`)
      await expect(page.getByTestId('topic-settings-about')).toBeVisible()
      await expect(page.getByTestId('topic-settings-about')).toHaveAttribute(
        'data-hydrated',
        'true',
      )

      const updatedName = `Updated Topic ${suffix}`
      const updatedMarkdown = `Updated markdown ${suffix}`
      await page.getByTestId('topic-edit-name-input').fill(updatedName)
      await page.getByTestId('topic-edit-markdown-input').fill(updatedMarkdown)

      const saveResponse = page.waitForResponse(
        res =>
          res.url().includes(`/api/v1/topics/${editTopic.id}`) &&
          res.request().method() === 'PATCH' &&
          res.ok(),
      )
      await page.getByTestId('save-basic-info').click()
      await saveResponse

      await expect(page.getByText('Basic info updated')).toBeVisible()

      await reloadPage(page)
      await expect(page.getByTestId('topic-settings-about')).toHaveAttribute(
        'data-hydrated',
        'true',
      )
      await expect(page.getByTestId('topic-edit-name-input')).toHaveValue(updatedName)
      await expect(page.getByTestId('topic-edit-markdown-input')).toHaveValue(updatedMarkdown)
    })
  })

  test.describe('regular user boundary', () => {
    test(
      'regular user sees no settings tab on topic detail and is refused on topic mutation APIs',
      { tag: '@smoke' },
      async ({ page }) => {
        await withCleanUser(page)
        await navigateTo(page, `/topic/${topicId}`)

        await expect(page.getByTestId('topic-detail-header')).toBeVisible()
        await expect(page.getByTestId('topic-detail-tab-settings')).toBeHidden()

        const patchResponse = await apiRequest(page, 'PATCH', `/api/v1/topics/${topicId}`, {
          name: 'Blocked',
        })
        expect(patchResponse.status()).toBe(403)

        const mergeResponse = await apiRequest(page, 'POST', `/api/v1/topics/${topicId}/merges`, {
          destination_topic_id: sourceTopicId,
        })
        expect(mergeResponse.status()).toBe(403)

        const aliasResponse = await apiRequest(page, 'POST', `/api/v1/topics/${topicId}/aliases`, {
          aliases: ['blocked'],
        })
        expect(aliasResponse.status()).toBe(403)
      },
    )

    test(
      'regular user hitting /topic/<id>/settings/about is redirected to /feed/news',
      { tag: '@smoke' },
      async ({ page }) => {
        await withCleanUser(page)
        await navigateTo(page, `/topic/${topicId}/settings/about`)
        await expect(page).toHaveURL('/feed/news')
      },
    )

    test(
      'regular user hitting /topic/<id>/settings/merge is redirected to /feed/news',
      { tag: '@smoke' },
      async ({ page }) => {
        await withCleanUser(page)
        await navigateTo(page, `/topic/${topicId}/settings/merge`)
        await expect(page).toHaveURL('/feed/news')
      },
    )

    test(
      'regular user hitting /source/<id>/settings/source is redirected to /feed/news',
      { tag: '@smoke' },
      async ({ page }) => {
        await withCleanUser(page)
        await navigateTo(page, `/source/${sourceTopicId}/settings/source`)
        await expect(page).toHaveURL('/feed/news')
      },
    )
  })

  test.describe('site moderator boundary', () => {
    test(
      'site moderator sees no settings tab on topic detail and is refused on topic mutation API',
      { tag: '@smoke' },
      async ({ page }) => {
        await loginAsUser(page, moderatorId)
        await navigateTo(page, `/topic/${topicId}`)

        await expect(page.getByTestId('topic-detail-header')).toBeVisible()
        await expect(page.getByTestId('topic-detail-tab-settings')).toBeHidden()

        const patchResponse = await apiRequest(page, 'PATCH', `/api/v1/topics/${topicId}`, {
          name: 'Blocked',
        })
        expect(patchResponse.status()).toBe(403)
      },
    )

    test(
      'site moderator hitting /topic/<id>/settings/behavior is redirected to /feed/news',
      { tag: '@smoke' },
      async ({ page }) => {
        await loginAsUser(page, moderatorId)
        await navigateTo(page, `/topic/${topicId}/settings/behavior`)
        await expect(page).toHaveURL('/feed/news')
      },
    )
  })
})

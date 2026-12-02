import { test, expect } from '../../helpers/test.mts'
import { navigateTo, randomSuffix, waitForBelowFoldHydration } from 'vouchington-tooling/playwright'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { setFeatureFlags } from '../../helpers/feature-flags.mts'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import { linkTopicHostname } from '../../helpers/link-topic-hostname.mts'
import { insertTestFediverseInstanceMetadata } from '../../helpers/insert-test-fediverse-instance.mts'

test.describe('Fediverse Instances Page', () => {
  test.use({ storageState: AUTH_STATE })

  test('filters the dedicated directory and renders classification, trust, and actions', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    const hostname = `mastodon-${suffix}.example`
    const { id: topicId } = await insertTestTopic(
      hostname,
      `instance-${suffix}`,
      'fediverse_instance',
    )
    const hostnameId = await linkTopicHostname(topicId, hostname)
    await insertTestFediverseInstanceMetadata(topicId, hostnameId, {
      software: 'mastodon',
      protocol: 'activitypub',
      version: '4.4.0',
      totalUsers: 1200,
      monthlyActiveUsers: 340,
      openRegistrations: true,
    })

    await setFeatureFlags(page, { fediverse: true })
    await navigateTo(page, '/instances')
    await waitForBelowFoldHydration(page)

    await expect(page.getByRole('heading', { level: 1 })).toContainText('Fediverse Instances')

    const searchInput = page.getByTestId('list-filters-search-input')
    await searchInput.fill(hostname)
    await searchInput.press('Enter')
    await expect(page).toHaveURL(new RegExp(`q=${hostname.replace(/\./g, '\\.')}`))
    await expect(page).toHaveURL(/sort=relevance/)

    await page.getByTestId('list-filters-sort-trigger').press(' ')
    await page.getByTestId('list-filters-sort-option-new').click()
    await expect(page).toHaveURL(/sort=new/)

    const item = page.getByTestId('topic-card').filter({ hasText: hostname })
    await expect(item).toBeVisible()
    await expect(item.getByTestId('fediverse-instance-card-metadata')).toContainText(
      'mastodon 4.4.0',
    )
    await expect(item.getByTestId('fediverse-instance-card-metadata')).toContainText('Trusted')
    const followButton = item.getByTestId('follow-button')
    await expect(followButton).toBeVisible()
    await expect(item.getByTestId('entity-bookmark-button')).toBeVisible()

    const followResponse = page.waitForResponse(
      r =>
        r.request().method() === 'PUT' &&
        r.url().includes(`/api/v1/bookmarks/topic/${topicId}/follow`) &&
        r.ok(),
    )
    await followButton.click()
    await followResponse
    await expect(followButton).toHaveAttribute('aria-pressed', 'true')

    await item.getByRole('link', { name: hostname }).click()
    await expect(page).toHaveURL(new RegExp(`/instance/instance-${suffix}/posts$`))
    await expect(page.getByTestId('fediverse-instance-metadata')).toBeVisible()
  })
})

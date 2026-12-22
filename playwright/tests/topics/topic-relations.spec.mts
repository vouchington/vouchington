import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { loginAsUser, withCleanUser } from '../../helpers/auth.mts'
import { apiRequest } from '../../helpers/api-request.mts'
import { getAsideLocator } from '../../helpers/aside-locator.mts'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import { ensureSidebarOpen } from '../../helpers/layout-collapse.mts'
import { chooseVote, voteTrigger } from '../../helpers/semantic-vote.mts'
import {
  CONTRIBUTING_USER_AGE_MS,
  createTestUserWithAge,
} from '../../../backend/test-helpers/index.mts'
import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'

test.describe('Topic relations and voting', () => {
  test('follows a topic, verifies it on /my/topics/following, and unfollows it', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    const topicName = `PW Follow Topic ${suffix}`
    const topic = await insertTestTopic(topicName, `pw-follow-topic-${suffix}`)
    await withCleanUser(page)

    await navigateTo(page, `/topic/${topic.id}/posts`)

    const followButton = page.getByTestId('follow-button')
    await expect(followButton).toBeVisible()
    await expect(followButton).toBeEnabled()

    const followResponse = page.waitForResponse(
      r =>
        r.request().method() === 'PUT' &&
        r.url().includes(`/api/v1/bookmarks/topic/${topic.id}/follow`) &&
        r.ok(),
    )
    await followButton.click()
    await followResponse
    await expect(followButton).toHaveAttribute('aria-pressed', 'true')

    const sidebar = await ensureSidebarOpen(page)
    await sidebar.getByTestId('sidebar-nav-my-topics-following').click()

    await expect(page).toHaveURL('/my/topics/following')
    await expect(page.getByTestId('my-topics-following-page')).toBeVisible()
    const card = page.getByTestId('topic-card').filter({ hasText: topicName })
    await expect(card).toBeVisible()

    const href = `/topic/pw-follow-topic-${suffix}/posts`
    await expect(card.getByRole('link', { name: topicName, exact: true })).toHaveAttribute(
      'href',
      href,
    )
    const response = await page.request.get(href, { maxRedirects: 0 })
    expect(response.status()).toBe(200)

    const cardFollowButton = card.getByTestId('follow-button')
    await expect(cardFollowButton).toBeVisible()
    await expect(cardFollowButton).toBeEnabled()

    const unfollowResponse = page.waitForResponse(
      r =>
        r.request().method() === 'DELETE' &&
        r.url().includes(`/api/v1/bookmarks/topic/${topic.id}/follow`) &&
        r.ok(),
    )
    await cardFollowButton.click()
    await unfollowResponse

    await reloadPage(page)
    await expect(page.getByTestId('topic-card').filter({ hasText: topicName })).toHaveCount(0)
  })

  test('mutes a topic from actions aside, verifies it on /my/topics/muted, and unmutes it', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    const topicName = `PW Mute Topic ${suffix}`
    const topic = await insertTestTopic(topicName, `pw-mute-topic-${suffix}`)
    await withCleanUser(page)

    await navigateTo(page, `/topic/${topic.id}/posts`)

    const muteButton = getAsideLocator(page, 'entity-bookmark-button')
    await expect(muteButton).toBeVisible()
    await expect(muteButton).toBeEnabled()

    const muteResponse = page.waitForResponse(
      r =>
        r.request().method() === 'PUT' &&
        r.url().includes(`/api/v1/bookmarks/topic/${topic.id}/mute`) &&
        r.ok(),
    )
    await muteButton.click()
    await muteResponse
    await expect(muteButton).toHaveAttribute('aria-pressed', 'true')

    const sidebar = await ensureSidebarOpen(page)
    await sidebar.getByTestId('sidebar-nav-my-topics-muted').click()

    await expect(page).toHaveURL('/my/topics/muted')
    await expect(page.getByTestId('my-topics-muted-page')).toBeVisible()
    const card = page.getByTestId('topic-card').filter({ hasText: topicName })
    await expect(card).toBeVisible()

    // RelationManagementAction renders as a sibling of TopicCard inside the clean user's single-item list.
    const unmuteButton = page
      .getByTestId('my-topics-muted-page')
      .getByTestId('relation-management-action')
    await expect(unmuteButton).toBeVisible()
    await expect(unmuteButton).toBeEnabled()

    const unmuteResponse = page.waitForResponse(
      r =>
        r.request().method() === 'DELETE' &&
        r.url().includes(`/api/v1/bookmarks/topic/${topic.id}/mute`) &&
        r.ok(),
    )
    await unmuteButton.click()
    await unmuteResponse

    await expect(page.getByTestId('topic-card').filter({ hasText: topicName })).toHaveCount(0)
    await reloadPage(page)
    await expect(page.getByTestId('topic-card').filter({ hasText: topicName })).toHaveCount(0)
  })

  test('shows a blocked topic on /my/topics/blocked and removes it on unblock', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    const topicName = `PW Block Topic ${suffix}`
    const topic = await insertTestTopic(topicName, `pw-block-topic-${suffix}`)
    await withCleanUser(page)

    // Web UI has no topic Block button, so seed the block via API.
    const res = await apiRequest(page, 'PUT', `/api/v1/bookmarks/topic/${topic.id}/block`)
    expect(res.ok()).toBe(true)

    await navigateTo(page, '/my/topics/blocked')
    await expect(page.getByTestId('my-topics-blocked-page')).toBeVisible()
    const card = page.getByTestId('topic-card').filter({ hasText: topicName })
    await expect(card).toBeVisible()

    const unblockButton = page
      .getByTestId('my-topics-blocked-page')
      .getByTestId('relation-management-action')
    await expect(unblockButton).toBeVisible()
    await expect(unblockButton).toBeEnabled()

    const unblockResponse = page.waitForResponse(
      r =>
        r.request().method() === 'DELETE' &&
        r.url().includes(`/api/v1/bookmarks/topic/${topic.id}/block`) &&
        r.ok(),
    )
    await unblockButton.click()
    await unblockResponse

    await expect(page.getByTestId('topic-card').filter({ hasText: topicName })).toHaveCount(0)
    await reloadPage(page)
    await expect(page.getByTestId('topic-card').filter({ hasText: topicName })).toHaveCount(0)
  })

  test('signed-in contributor can disavow a topic and state persists across reload', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    const contributor = requireTestValue(
      await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
      'Failed to create topic disavow contributor',
    )
    const topic = await insertTestTopic(`PW Disavow Topic ${suffix}`, `pw-disavow-topic-${suffix}`)

    await loginAsUser(page, contributor.id)
    await navigateTo(page, `/topic/${topic.id}/posts`)

    const trigger = voteTrigger(page, 'topic-vouch-disavow-vote').first()
    await expect(trigger).toBeVisible()
    await expect(trigger).toBeEnabled()

    const voteResponse = page.waitForResponse(
      r =>
        r.request().method() === 'PUT' &&
        r.url().includes(`/api/v1/topics/${topic.id}/vote`) &&
        r.ok(),
    )
    await chooseVote(page, 'topic-vouch-disavow-vote', 'disavow')
    await voteResponse

    await expect(trigger).toContainText('Disavow')
    await reloadPage(page)
    await expect(voteTrigger(page, 'topic-vouch-disavow-vote').first()).toContainText('Disavow')
  })
})

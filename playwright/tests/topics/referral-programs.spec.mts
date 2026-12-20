import { navigateTo, waitForBelowFoldHydration, reloadPage } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import { loginAsUser } from '../../helpers/auth.mts'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import { voteChoice, voteTrigger } from '../../helpers/semantic-vote.mts'
import { insertSemanticTopicLikeVote } from '../../helpers/topic-fixtures.mts'
import {
  CONTRIBUTING_USER_AGE_MS,
  createTestUserWithAge,
} from '../../../backend/test-helpers/index.mts'

test.describe('Referral Programs Page', () => {
  let contributorId: string

  test.beforeAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    const contributor = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    if (!contributor) throw new Error('Failed to create referral programs contributor')
    contributorId = contributor.id
  })

  test.beforeEach(async ({ page }) => {
    await loginAsUser(page, contributorId)
  })

  test('searches referral programs and opens topic detail page', async ({ page }) => {
    await navigateTo(page, '/referral-programs')

    await expect(page.getByTestId('page-header-title')).toContainText('Referral Programs')
    const searchInput = page.getByTestId('list-filters-search-input')
    await expect(searchInput).toBeVisible()
    await expect(searchInput).toBeEnabled()

    await searchInput.fill('Chase Sapphire Referral')
    await page.getByTestId('list-filters-search-submit').click()
    await expect(page).toHaveURL(url => url.searchParams.get('q') === 'Chase Sapphire Referral')

    const cardLink = page
      .getByTestId('topic-card')
      .filter({ hasText: 'Chase Sapphire Referral' })
      .first()
      .getByRole('link', { name: 'Chase Sapphire Referral', exact: true })
    const href = await cardLink.getAttribute('href')
    expect(href).toMatch(/^\/referral-program\/[^/]+\/referral-links$/)
    const response = await page.request.get(href!, { maxRedirects: 0 })
    expect(response.status()).toBe(200)
    await cardLink.click()

    await expect(page).toHaveURL(/\/referral-program\/.+\/referral-links$/)
    await expect(page.getByTestId('topic-detail-header')).toBeVisible()
  })

  test('anonymous viewer searches referral programs without vote triggers and opens detail', async ({
    page,
  }) => {
    await page.context().clearCookies()
    await navigateTo(page, '/referral-programs')

    await expect(voteTrigger(page, 'score-vote')).toHaveCount(0)

    const searchInput = page.getByTestId('list-filters-search-input')
    await expect(searchInput).toBeEnabled()
    await searchInput.fill('Chase Sapphire Referral')
    await searchInput.press('Enter')

    await expect(page).toHaveURL(url => url.searchParams.get('q') === 'Chase Sapphire Referral')
    await expect(voteTrigger(page, 'score-vote')).toHaveCount(0)

    await page
      .getByTestId('topic-card')
      .filter({ hasText: 'Chase Sapphire Referral' })
      .first()
      .getByRole('link', { name: 'Chase Sapphire Referral', exact: true })
      .click()

    await expect(page).toHaveURL(/\/referral-program\/.+\/referral-links$/)
    await expect(page.getByTestId('signed-out-follow-link')).toBeVisible()
  })

  test('authenticated contributor sees prior vote state, updates vote, and persists across reload', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    const topicName = `Playwright Referral Test ${suffix}`
    const { id: topicId } = await insertTestTopic(
      topicName,
      `playwright-referral-test-${suffix}`,
      'referral_program',
    )

    // Insert a semantic Like (+1) for the test user on this topic.
    // topic_votes is an append-only log table with no unique constraint on (user_id, topic_id)
    await insertSemanticTopicLikeVote(contributorId, topicId)

    await navigateTo(page, '/referral-programs')

    const main = page.getByRole('main')
    const searchInput = main.getByTestId('list-filters-search-input')
    await expect(searchInput).toBeEnabled()
    await searchInput.fill(topicName)
    await main.getByTestId('list-filters-search-submit').click()

    await expect(page).toHaveURL(url => url.searchParams.get('q') === topicName)

    const card = main.getByTestId('topic-card').filter({ hasText: topicName })
    const trigger = voteTrigger(card, 'score-vote')
    await expect(trigger).toBeVisible()
    await expect(trigger).toContainText('Like')

    await expect(trigger).toBeEnabled()
    const voteResponse = page.waitForResponse(
      r =>
        r.request().method() === 'PUT' &&
        r.url().includes(`/api/v1/topics/${topicId}/vote`) &&
        r.ok(),
    )
    await trigger.click()
    await voteChoice(page, 'score-vote', 'vouch').click()
    await voteResponse

    await expect(trigger).toContainText('Vouch')

    await reloadPage(page)
    await waitForBelowFoldHydration(page)

    await expect(trigger).toContainText('Vouch')
  })
})

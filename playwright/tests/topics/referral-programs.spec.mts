import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { navigateTo, randomSuffix } from 'vouchington-tooling/playwright'
import { loginAsUser } from '../../helpers/auth.mts'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import { voteTrigger } from '../../helpers/semantic-vote.mts'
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

  test('should display referral programs list page', async ({ page }) => {
    await navigateTo(page, '/referral-programs')

    await expect(page.getByTestId('page-header-title')).toContainText('Referral Programs')
    await expect(page.getByTestId('list-filters-search-input')).toBeVisible()
  })

  test('should not show vote buttons for anonymous viewers', async ({ page }) => {
    await page.context().clearCookies()
    await navigateTo(page, '/referral-programs')
    await expect(voteTrigger(page, 'score-vote')).toHaveCount(0)
  })

  test('should show vote buttons and prior vote state for authenticated users', async ({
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
    await main.getByRole('searchbox', { name: 'Search list' }).fill(topicName)
    await main.getByRole('button', { name: 'Search', exact: true }).click()

    await expect(page).toHaveURL(url => url.searchParams.get('q') === topicName)

    const card = main.getByTestId('topic-card').filter({ hasText: topicName })
    const trigger = voteTrigger(card, 'score-vote')
    await expect(trigger).toBeVisible()
    await expect(trigger).toContainText('Like')
  })
})

import { test, expect } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { setFeatureFlags } from '../../helpers/feature-flags.mts'
import { voteTrigger, voteChoice } from '../../helpers/semantic-vote.mts'
import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import {
  createTestUser,
  insertTestPost,
  setPostVotesCountForTest,
} from '../../../backend/test-helpers/index.mts'
import { createTestMembership } from '../../../backend/test-helpers/entities/memberships.mts'

test.describe('Plus downvote count gate', () => {
  test('hides post downvote count for free member and reveals it after Plus activation', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    const author = await createTestUser({ username: `plus-gate-${suffix}` })
    const postId = await insertTestPost({
      title: `Plus gate post ${suffix}`,
      slug: `plus-gate-post-${suffix}`,
      createdById: author.id,
      markdown: 'Testing Plus downvote visibility gate.',
    })
    await setPostVotesCountForTest({ postId, up: 7, down: 3 })

    const viewer = await withCleanUser(page)
    await setFeatureFlags(page, { memberships: true })

    await navigateTo(page, `/discussion/${postId}`)

    await expect(page.getByTestId('vote-count-up')).toContainText('+7')
    await expect(page.getByTestId('vote-count-down')).toHaveCount(0)

    // Open the semantic vote popover and close without voting so seeded counts stay intact.
    await voteTrigger(page, 'score-vote').click()
    await expect(voteChoice(page, 'score-vote', 'vouch')).toBeVisible()
    await page.keyboard.press('Escape')

    await createTestMembership({
      user_id: viewer.id,
      plan: 'plus',
      status: 'active',
      stripe_customer_id: `cus_pw_${suffix}`,
    })

    await reloadPage(page)

    await expect(page.getByTestId('vote-count-up')).toContainText('+7')
    await expect(page.getByTestId('vote-count-down')).toBeVisible()
    await expect(page.getByTestId('vote-count-down')).toContainText('3')
  })
})

import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { navigateTo, randomSuffix, waitForBelowFoldHydration } from 'vouchington-tooling/playwright'
import { loginAsUser } from '../../helpers/auth.mts'
import { chooseVote, voteTrigger } from '../../helpers/semantic-vote.mts'
import {
  CONTRIBUTING_USER_AGE_MS,
  createTestUserWithAge,
  insertTestUrlHostname,
} from '../../../backend/test-helpers/index.mts'

// Seeded hostname from playwright-test-data — example.com with a crawler attached
const SEEDED_HOSTNAME = 'example.com'

test.describe('Domain Voting', () => {
  let contributorId: string
  let freshHostname = ''

  test.beforeAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    const contributor = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    if (!contributor) throw new Error('Failed to create domain voting contributor')
    contributorId = contributor.id
    freshHostname = `pw-domain-vote-${randomSuffix()}.example.net`
    await insertTestUrlHostname({ hostname: freshHostname })
  })

  test.beforeEach(async ({ page }) => {
    await loginAsUser(page, contributorId)
  })

  test('signed-in user: vote on domain updates count and persists across reload', async ({
    page,
  }) => {
    await navigateTo(page, `/domain/${freshHostname}`)

    const trigger = voteTrigger(page, 'hostname-vouch-disavow-vote')
    await expect(trigger).toBeVisible()
    await expect(trigger).toBeEnabled()
    await expect(page.getByTestId('vote-count-up')).toContainText('+0')
    await expect(page.getByTestId('vote-count-down')).toContainText('−0')
    await waitForBelowFoldHydration(page)

    const vouchResponse = page.waitForResponse(
      r =>
        r.request().method() === 'PUT' &&
        /\/api\/v1\/hostnames\/[^/]+\/vote$/.test(new URL(r.url()).pathname) &&
        r.ok(),
    )
    await chooseVote(page, 'hostname-vouch-disavow-vote', 'vouch')
    await vouchResponse

    await expect(trigger).toContainText('Vouch')
    await expect(page.getByTestId('vote-count-up')).toContainText('+1')

    await page.reload()
    await expect(trigger).toContainText('Vouch')
    await waitForBelowFoldHydration(page)

    const disavowResponse = page.waitForResponse(
      r =>
        r.request().method() === 'PUT' &&
        /\/api\/v1\/hostnames\/[^/]+\/vote$/.test(new URL(r.url()).pathname) &&
        r.ok(),
    )
    await chooseVote(page, 'hostname-vouch-disavow-vote', 'disavow')
    await disavowResponse

    await expect(trigger).toContainText('Disavow')
    await expect(page.getByTestId('vote-count-down')).toContainText('−1')

    await page.reload()
    await expect(trigger).toContainText('Disavow')
  })

  test('anonymous user: vote controls render on domain detail page', async ({ page }) => {
    await page.context().clearCookies()
    await navigateTo(page, `/domain/${SEEDED_HOSTNAME}`)

    const voteComponent = page.getByTestId('hostname-vouch-disavow-vote')
    await expect(voteComponent).toBeVisible()
  })

  test('anonymous user: vote buttons link to login when signed out', async ({ page }) => {
    await page.context().clearCookies()
    await navigateTo(page, `/domain/${SEEDED_HOSTNAME}`)

    const signedOutLinks = page.getByTestId('hostname-vouch-disavow-vote-sign-in')
    await expect(signedOutLinks.first()).toBeVisible()
  })
})

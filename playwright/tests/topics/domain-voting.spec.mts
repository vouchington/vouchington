import { navigateTo, waitForBelowFoldHydration, reloadPage } from '../../helpers/hydration.mts'
import { test, expect, type Page } from '../../helpers/test.mts'
import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
import { loginAsUser } from '../../helpers/auth.mts'
import { chooseVote, voteTrigger } from '../../helpers/semantic-vote.mts'
import { signInOnLoginPage } from '../../helpers/sign-in-on-login-page.mts'
import {
  CONTRIBUTING_USER_AGE_MS,
  createTestUserWithAge,
  insertTestUrlHostname,
} from '../../../backend/test-helpers/index.mts'

// Seeded hostname from playwright-test-data — example.com with a crawler attached
const SEEDED_HOSTNAME = 'example.com'

async function castDomainVote(page: Page, choice: 'vouch' | 'disavow') {
  const voteResponse = page.waitForResponse(
    response =>
      /\/api\/v1\/hostnames\/[^/]+\/vote$/.test(new URL(response.url()).pathname) &&
      response.request().method() === 'PUT',
  )
  await chooseVote(page, 'hostname-vouch-disavow-vote', choice)
  const response = await voteResponse
  expect(response.ok()).toBe(true)
}

test.describe('Domain Voting', () => {
  test('signed-in user: vote on domain updates count and persists across reload', async ({
    page,
  }) => {
    const contributor = requireTestValue(
      await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
      'Failed to create domain voting contributor',
    )
    const freshHostname = `pw-domain-vote-${randomSuffix()}.example.net`
    await insertTestUrlHostname({ hostname: freshHostname })
    await loginAsUser(page, contributor.id)

    await navigateTo(page, `/domain/${freshHostname}`)

    const trigger = voteTrigger(page, 'hostname-vouch-disavow-vote')
    await expect(trigger).toBeVisible()
    await expect(trigger).toBeEnabled()
    await expect(page.getByTestId('vote-count-up')).toContainText('+0')
    await expect(page.getByTestId('vote-count-down')).toContainText('−0')
    await waitForBelowFoldHydration(page)

    await castDomainVote(page, 'vouch')
    await expect(trigger).toContainText('Vouch')
    await expect(page.getByTestId('vote-count-up')).toContainText('+1')

    await reloadPage(page)
    await expect(trigger).toContainText('Vouch')
    await waitForBelowFoldHydration(page)

    await castDomainVote(page, 'disavow')
    await expect(trigger).toContainText('Disavow')
    await expect(page.getByTestId('vote-count-down')).toContainText('−1')

    await reloadPage(page)
    await expect(trigger).toContainText('Disavow')
  })

  test('signed-out user clicks domain vote CTA, signs in, and casts a domain vote', async ({
    page,
  }) => {
    const contributor = requireTestValue(
      await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
      'Failed to create domain voting contributor',
    )
    const email = requireTestValue(
      contributor.email_address,
      'Expected domain voting contributor email address',
    )

    await navigateTo(page, `/domain/${SEEDED_HOSTNAME}`)

    await expect(page.getByTestId('hostname-vouch-disavow-vote')).toBeVisible()
    await expect(voteTrigger(page, 'hostname-vouch-disavow-vote')).toHaveCount(0)

    const signInLink = page.getByTestId('hostname-vouch-disavow-vote-sign-in').first()
    await expect(signInLink).toBeVisible()
    await signInLink.click()

    await expect(page).toHaveURL(/\/login\?next=%2Fdomain%2Fexample\.com&intent=vote$/)
    await expect(
      page.getByText("Sign in to cast your vote. We'll send you right back."),
    ).toBeVisible()

    await signInOnLoginPage(page, email)
    await expect(page).toHaveURL(`/domain/${SEEDED_HOSTNAME}`)

    const trigger = voteTrigger(page, 'hostname-vouch-disavow-vote')
    await expect(trigger).toBeVisible()

    await castDomainVote(page, 'vouch')
    await expect(trigger).toContainText('Vouch')

    await reloadPage(page)
    await waitForBelowFoldHydration(page)
    await expect(trigger).toContainText('Vouch')
  })
})

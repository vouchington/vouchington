import { navigateTo, waitForBelowFoldHydration } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
import { loginAsUser } from '../../helpers/auth.mts'
import { voteChoice, voteTrigger } from '../../helpers/semantic-vote.mts'
import {
  CONTRIBUTING_USER_AGE_MS,
  createTestUserWithAge,
  insertTestUrlHostname,
} from '../../../backend/test-helpers/index.mts'

test.describe('Domains Page', () => {
  let hostname1 = ''
  let hostname2 = ''
  let contributorId = ''

  test.beforeAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    hostname1 = `pw-domains-1-${randomSuffix()}.example.net`
    hostname2 = `pw-domains-2-${randomSuffix()}.example.net`
    await insertTestUrlHostname({ hostname: hostname1 })
    await insertTestUrlHostname({ hostname: hostname2 })
    const contributor = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    if (!contributor) throw new Error('Failed to create domains test contributor')
    contributorId = contributor.id
  })

  test('searches domains, preserves card layout without Top URLs, and opens domain detail', async ({
    page,
  }) => {
    await navigateTo(page, '/domains')

    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.getByTestId('page-header-description')).toBeVisible()
    await expect(page.getByTestId('domain-detail-top-urls-heading')).toHaveCount(0)
    await waitForBelowFoldHydration(page)

    const searchInput = page.getByTestId('domains-search-input')
    await expect(searchInput).toBeEnabled()
    await searchInput.pressSequentially(hostname1)
    await page.getByTestId('domains-search-submit').click()
    await expect(page).toHaveURL(url => url.searchParams.get('query') === hostname1)

    const card = page.getByRole('article').filter({ hasText: hostname1 }).first()
    await expect(card).toBeVisible()
    await expect(page.getByTestId('domain-detail-top-urls-heading')).toHaveCount(0)
    await expect(card.getByTestId('hostname-vouch-disavow-vote')).toBeVisible()

    const signInVote = card.getByTestId('hostname-vouch-disavow-vote-sign-in').first()
    await expect(signInVote).toBeVisible()

    const cardBox = await card.boundingBox()
    const buttonBox = await signInVote.boundingBox()
    const cardRect = requireTestValue(cardBox, 'Expected domain card box')
    const buttonRect = requireTestValue(buttonBox, 'Expected domain vote button box')
    expect(buttonRect.x).toBeLessThan(cardRect.x + cardRect.width / 2)

    await card.getByTestId('domains-list-hostname-link').click()
    await expect(page).toHaveURL(`/domain/${hostname1}`)
    await expect(page.getByTestId('domain-detail-heading')).toHaveText(hostname1)
  })

  test('signed-in user can vote on a domain from /domains and see it persist on detail', async ({
    page,
  }) => {
    await loginAsUser(page, contributorId)
    await navigateTo(page, '/domains')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await waitForBelowFoldHydration(page)

    const searchInput = page.getByTestId('domains-search-input')
    await expect(searchInput).toBeEnabled()
    await searchInput.pressSequentially(hostname2)
    await page.getByTestId('domains-search-submit').click()
    await expect(page).toHaveURL(url => url.searchParams.get('query') === hostname2)

    const card = page.getByRole('article').filter({ hasText: hostname2 }).first()
    await expect(card).toBeVisible()

    const trigger = voteTrigger(card, 'hostname-vouch-disavow-vote')
    await expect(trigger).toBeEnabled()
    const voteResponse = page.waitForResponse(
      r =>
        r.request().method() === 'PUT' &&
        /\/api\/v1\/hostnames\/[^/]+\/vote$/.test(new URL(r.url()).pathname) &&
        r.ok(),
    )
    await trigger.click()
    await voteChoice(page, 'hostname-vouch-disavow-vote', 'vouch').click()
    await voteResponse

    await expect(trigger).toContainText('Vouch')
    await expect(card.getByTestId('vote-count-up')).toContainText('+1')

    await card.getByTestId('domains-list-hostname-link').click()
    await expect(page).toHaveURL(`/domain/${hostname2}`)
    await expect(voteTrigger(page, 'hostname-vouch-disavow-vote')).toContainText('Vouch')
  })
})

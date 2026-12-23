import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { confirmAccountChange } from '../../helpers/account-confirmation.mts'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import { randomSuffix, requireTestValue } from '@vouchington/playwright'
import { chooseVote, voteTrigger } from '../../helpers/semantic-vote.mts'
import { createEmailVerificationToken } from '../../../backend/services/my/email-address-verification.mts'
import {
  generateTestTotpSecret,
  insertTestTotpAuthenticator,
} from '../../../backend/test-helpers/entities/totp.mts'
import {
  CONTRIBUTING_USER_AGE_MS,
  connectTestOAuthAccount,
  createTestUserWithAge,
  insertTestOAuthAccount,
} from '../../../backend/test-helpers/index.mts'

test.describe('Email verification recovery', () => {
  test('OAuth user without an email verifies one and manually retries a vote', async ({ page }) => {
    const unique = randomSuffix()
    const user = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS, {
      noEmail: true,
      username: `oauth-no-email-${unique}`,
    })
    const oauthUser = requireTestValue(user, 'Failed to create OAuth user without an email address')

    const providerUserId = `oauth-no-email-${unique}`
    await insertTestOAuthAccount('x', providerUserId)
    await connectTestOAuthAccount('x', oauthUser.id, providerUserId)
    // Fresh confirmation discovers enrolled methods before the mutation starts.
    await insertTestTotpAuthenticator(
      oauthUser.id,
      `email-recovery-${unique}`,
      undefined,
      generateTestTotpSecret(),
    )

    const topic = await insertTestTopic(
      `Email Recovery Vote ${unique}`,
      `email-recovery-vote-${unique}`,
    )
    const emailAddress = `tests+oauth-recovery-${unique}@voucha.ai`

    await loginAsUser(page, oauthUser.id)
    await navigateTo(page, `/topic/${topic.id}/discussions`)

    const voteButton = voteTrigger(page, 'topic-vouch-disavow-vote')
    await expect(voteButton).toBeVisible()
    await chooseVote(page, 'topic-vouch-disavow-vote', 'vouch')

    const recoveryDialog = page.getByRole('dialog', { name: 'Verify your email' })
    await expect(recoveryDialog).toBeVisible()
    await expect(voteButton).toBeVisible()

    await recoveryDialog.getByTestId('add-email-form-cancel').click()
    await expect(recoveryDialog).toBeHidden()
    await chooseVote(page, 'topic-vouch-disavow-vote', 'vouch')
    await expect(recoveryDialog).toBeVisible()

    await recoveryDialog.getByLabel('New email address').pressSequentially(emailAddress)
    const requestCompleted = page.waitForResponse(
      response =>
        response.url().endsWith('/api/v1/my/email-addresses') &&
        response.request().method() === 'POST',
    )
    await recoveryDialog.getByRole('button', { name: 'Send verification code' }).click()
    await confirmAccountChange(page, oauthUser.id)
    expect((await requestCompleted).ok()).toBe(true)

    // The sent code is deliberately unavailable from token storage. Replace the
    // pending code through the same service so this browser flow can enter a raw code.
    const { token: verificationToken } = await createEmailVerificationToken(
      oauthUser.id,
      emailAddress,
    )

    const verificationCompleted = page.waitForResponse(
      response =>
        response.url().includes('/api/v1/my/email-addresses/') &&
        response.url().endsWith('/verifications') &&
        response.request().method() === 'POST',
    )
    await recoveryDialog.getByLabel('Verification code').pressSequentially(verificationToken)
    await confirmAccountChange(page, oauthUser.id)
    expect((await verificationCompleted).ok()).toBe(true)

    await expect(recoveryDialog).toHaveCount(0)
    await expect(page.locator('[data-sonner-toast]')).toContainText(
      'Email verified. Try your action again.',
    )
    await expect(voteButton).toContainText('Vote')

    await chooseVote(page, 'topic-vouch-disavow-vote', 'vouch')
    await expect(voteButton).toContainText('Vouch')
  })
})

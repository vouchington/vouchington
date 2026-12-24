import { randomInt } from 'node:crypto'
import { expect, type Page } from './test.mts'
import { randomSuffix } from '@vouchington/playwright'
import { insertEmailAddressLoginToken } from '../../backend/test-helpers/entities/email-addresses.mts'
import { bindReAuthEmailCodeRequestSlot } from '../../backend/services/users/email-auth-rate-limits.mts'
import { getActiveTestUserSessions } from '../../backend/test-helpers/entities/user-sessions.mts'
import {
  generateTestTotpCode,
  insertTestTotpAuthenticator,
} from '../../backend/test-helpers/entities/totp.mts'

const CODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

/** Each confirmation gets its own fixture factor; never replay a consumed TOTP step. */
export async function confirmAccountChange(page: Page, userId: string): Promise<void> {
  const dialog = page.getByTestId('mfa-reauth-dialog')
  await expect(dialog).toBeVisible()
  await insertTestTotpAuthenticator(userId, randomSuffix())
  // The selected pane can appear alongside the method selector.
  const totpInput = dialog.getByRole('textbox', {
    name: 'Enter the 6-digit code from your authenticator app',
  })
  const totpChoice = dialog.getByRole('button', { name: /Authenticator app/i })
  await expect(totpInput.or(totpChoice).first()).toBeVisible()
  if (!(await totpInput.isVisible())) await totpChoice.click()
  await totpInput.pressSequentially(generateTestTotpCode())
  await expect(dialog).toBeHidden()
}

/**
 * Confirms with an email code for a user whose only method is email. The sent code is unreadable
 * (only its hash is stored), so a known replacement is issued for the same session, as the
 * email-verification recovery spec does. Like a sent code, the replacement is bound to the session's
 * resend interval, so using it lets the next confirmation send a code at once.
 */
export async function confirmAccountChangeWithEmail(
  page: Page,
  user: { id: string; email_address?: string | null },
): Promise<void> {
  if (!user.email_address) throw new Error('confirmAccountChangeWithEmail: user has no email')
  const dialog = page.getByTestId('mfa-reauth-dialog')
  await expect(dialog).toBeVisible()
  const sent = page.waitForResponse(
    response =>
      new URL(response.url()).pathname === '/api/v1/auth/mfa/re-auth/email/tokens' &&
      response.request().method() === 'POST',
  )
  await dialog.getByTestId('verification-panes-email-send-code').click()
  expect((await sent).ok()).toBe(true)
  const [session] = await getActiveTestUserSessions(user.id)
  if (!session) throw new Error('confirmAccountChangeWithEmail: the user has no active session')
  const code = Array.from(
    { length: 10 },
    () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)],
  ).join('')
  const codeHash = await insertEmailAddressLoginToken(user.email_address, code, false, {
    purpose: 're_auth',
    currentUserId: user.id,
    session: { sid: session.id, did: session.device_id },
  })
  await bindReAuthEmailCodeRequestSlot(session.id, codeHash)
  // The field has the focus as soon as the code is sent, and Enter submits it.
  await expect(dialog.getByLabel('Verification code')).toBeFocused()
  await page.keyboard.type(code)
  await page.keyboard.press('Enter')
  await expect(dialog).toBeHidden()
}

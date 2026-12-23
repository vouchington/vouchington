import { registerPostCommitAction } from '@data-stores/psql'
import {
  captureAccountSecurityAddress,
  notifyAccountSecurityChange,
} from '@services/mfa/account-change'
import type {
  ReAuthenticationClaim,
  RecentAuthentication,
} from '@services/mfa/recent-authentication'

/** Tells the member about a new key once it commits. The email never carries the key or its label. */
export async function registerApiKeyIssuedEmail(
  authentication: RecentAuthentication,
  claim: ReAuthenticationClaim,
  apiKeyEvent: 'created' | 'rotated',
): Promise<void> {
  const { query, userId } = authentication
  const emailAddress = await captureAccountSecurityAddress(userId, { query })
  registerPostCommitAction(query, () =>
    notifyAccountSecurityChange(emailAddress, { apiKeyEvent }, claim.uiLocale),
  )
}

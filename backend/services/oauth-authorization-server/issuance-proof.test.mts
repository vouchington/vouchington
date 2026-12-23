import { describe, expect, it } from 'vitest'
import { approveOAuthAuthorizationRequest } from './consent.mts'
import { recordOAuthGrantConsent } from './grant-consent.mts'
import type { AuthorizationRequestRow } from './consent-types.mts'
import type { AccountDeletionAuthentication } from '@services/mfa/recent-authentication'

/** Never called: the type check fails if any of these calls starts to compile. */
function grantWithoutRecentAuthentication(
  userId: string,
  request: AuthorizationRequestRow,
  deletion: AccountDeletionAuthentication,
) {
  // @ts-expect-error a user id is not a re-authentication claim
  void approveOAuthAuthorizationRequest(userId, request.id, 'binding')
  // @ts-expect-error a grant needs a RecentAuthentication, not a transaction or a user id
  void recordOAuthGrantConsent(userId, request, undefined)
  // @ts-expect-error a suspended member's deletion proof cannot write a grant
  void recordOAuthGrantConsent(deletion, request, undefined)
}

describe('OAuth grant issuance', () => {
  it('has no signature that skips recent authentication', () => {
    expect(grantWithoutRecentAuthentication).toBeTypeOf('function')
  })
})

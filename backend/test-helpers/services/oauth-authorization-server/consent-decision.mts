import {
  approveOAuthAuthorizationRequest,
  denyOAuthAuthorizationRequest,
} from '../../../services/oauth-authorization-server/index.mts'
import {
  createTestReAuthenticationClaim,
  discardTestAccountChangeSession,
} from '../../re-authentication.mts'

/** Decides as the consent route would, then drops the session the confirmation came from. */
export async function decideTestConsent(
  userId: string,
  requestId: string,
  decision: 'approve' | 'deny',
  bindingHash: string,
  mfaVerifiedAt?: number,
) {
  if (decision === 'deny') return denyOAuthAuthorizationRequest(userId, requestId, bindingHash)
  const claim = await createTestReAuthenticationClaim(userId)
  try {
    return await approveOAuthAuthorizationRequest(claim, requestId, bindingHash, mfaVerifiedAt)
  } finally {
    await discardTestAccountChangeSession(claim.session.sid)
  }
}

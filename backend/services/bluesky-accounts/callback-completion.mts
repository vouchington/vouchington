import createHttpError from 'http-errors'
import { claimBlueskyIdentity } from './claim-identity.mts'
import { verifyBlueskyAccountLinkCallback } from './link.mts'
import { connectBlueskyAccountToUser } from './connect.mts'
import {
  getBlueskyLinkAuthorizationForCallbackFromPrimary,
  rejectBlueskyLinkAuthorization,
  type BlueskyLinkAuthorization,
} from './link-authorization.mts'
import { persistNativeBlueskyLinkCompletion } from './native-completion-persistence.mts'

export async function completeWebBlueskyAccountLinkDurably(input: {
  params: string
  flowId: string
  currentUserId: string
}): Promise<{ did: string }> {
  // Web callbacks authenticate the user after peeking app state, so never reuse that earlier read.
  const authorization = await getBlueskyLinkAuthorizationForCallbackFromPrimary(input.flowId)
  if (authorization.callback_mode !== 'web') {
    await rejectBlueskyLinkAuthorization(authorization.id, authorization.user_id)
    throw createHttpError(400, 'Invalid Bluesky OAuth state')
  }
  if (authorization.user_id !== input.currentUserId) {
    await rejectBlueskyLinkAuthorization(authorization.id, authorization.user_id)
    throw createHttpError(
      403,
      'This Bluesky sign-in was started from a different Vouchington session',
    )
  }

  const did = await getClaimedBlueskyDid(input.params, authorization)
  try {
    await connectBlueskyAccountToUser(input.currentUserId, did, {
      linkAuthorizationId: input.flowId,
    })
  } catch (err) {
    await rejectBlueskyLinkAuthorization(authorization.id, authorization.user_id)
    throw err
  }
  return { did }
}

export async function completeNativeBlueskyAccountLinkDurably(input: {
  params: string
  flowId: string
  completionTokenHash: string
  authorization?: BlueskyLinkAuthorization
}): Promise<null> {
  const authorization = await getBlueskyLinkAuthorizationForCallbackFromPrimary(
    input.flowId,
    input.authorization,
  )
  if (authorization.callback_mode !== 'native') {
    await rejectBlueskyLinkAuthorization(authorization.id, authorization.user_id)
    throw createHttpError(400, 'Invalid Bluesky OAuth state')
  }
  await persistNativeBlueskyLinkCompletion({
    flowId: input.flowId,
    userId: authorization.user_id,
    did: await getClaimedBlueskyDid(input.params, authorization),
    tokenHash: input.completionTokenHash,
  })
  return null
}

// A repeated callback finds the DID already claimed and does not call Bluesky again.
async function getClaimedBlueskyDid(
  params: string,
  authorization: BlueskyLinkAuthorization,
): Promise<string> {
  if (authorization.claimed_did) return authorization.claimed_did
  // On the web, a failure here must not reject the authorization: a duplicate callback fails because
  // the first one has already used the state, and the first is still completing. On native, the
  // caller does reject it (resolveNativeBlueskyCallbackFailure), and the member signs in again.
  const identity = await verifyBlueskyAccountLinkCallback(
    new URLSearchParams(params),
    authorization,
  )
  try {
    await claimBlueskyIdentity(authorization, identity)
  } catch (err) {
    await rejectBlueskyLinkAuthorization(authorization.id, authorization.user_id)
    throw err
  }
  return identity.did
}

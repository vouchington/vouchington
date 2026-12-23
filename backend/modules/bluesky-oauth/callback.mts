import type { NodeOAuthClient } from '@atproto/oauth-client-node'
import {
  createProviderOperationSignal,
  rethrowProviderTransportError,
} from '@modules/api-egress-proxy'

// The SDK reports this reserved handle when an account's handle does not resolve back to its DID.
const UNVERIFIED_HANDLE = 'handle.invalid'

export interface BlueskyVerifiedIdentity {
  did: string
  // Null when the account's handle does not currently resolve back to its DID.
  handle: string | null
  state: string | null
}

// Completes the AT Protocol OAuth flow from the authorization server's redirect back to this app's
// callback route, and keeps only who signed in. The SDK deletes the matching state (replay
// prevention), validates the issuer and exchanges the code for tokens; those tokens stay in this
// operation's memory and are revoked before this returns.
//
// The handle is resolved from the signed-in DID, in both directions, rather than taken from what
// the user typed: they can type one handle and then sign in to a different account.
/* no-mistakes: integration=bluesky */
export async function completeBlueskyCallback(
  getClient: (signal: AbortSignal) => Promise<NodeOAuthClient>,
  params: URLSearchParams,
): Promise<BlueskyVerifiedIdentity> {
  // callback() has no signal parameter, so the deadline is injected into this client's fetch.
  const signal = createProviderOperationSignal()
  try {
    const client = await getClient(signal)
    const { session, state } = await client.callback(params)
    try {
      const { handle } = await client.identityResolver.resolve(session.did, {
        signal,
        noCache: true,
      })
      return { did: session.did, handle: handle === UNVERIFIED_HANDLE ? null : handle, state }
    } finally {
      // Best effort: the SDK ignores a failed revocation, and the tokens are never stored.
      await session.signOut()
    }
  } catch (err) {
    return rethrowProviderTransportError('Bluesky', err)
  }
}

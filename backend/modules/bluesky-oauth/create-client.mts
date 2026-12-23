import { fetchMaxSizeProcessor } from '@atproto-labs/fetch'
import type {
  NodeOAuthClient,
  NodeSavedSession,
  NodeSavedSessionStore,
  NodeSavedStateStore,
} from '@atproto/oauth-client-node'
import { createAtprotoOAuthClient } from '@vouchington/oauth-client/atproto'
import { apiEgressProxyTransport } from '@modules/api-egress-proxy'
import { getBlueskyClientMetadata } from './client-metadata.mts'
import { getBlueskyKeyset } from './keyset.mts'

// Counts decoded bytes, so a small compressed body cannot expand past it. Sign-in only reads
// discovery documents and tokens, which are far smaller.
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024

const limitResponseSize = fetchMaxSizeProcessor(MAX_RESPONSE_BYTES)

// The SDK requires a session store to complete a callback. Tokens are only needed until the
// identity is verified, so each client holds them in memory and nothing writes them anywhere else.
function createInMemorySessionStore(): NodeSavedSessionStore {
  const sessions = new Map<string, NodeSavedSession>()
  return {
    get: async did => sessions.get(did),
    set: async (did, session) => {
      sessions.set(did, session)
    },
    del: async did => {
      sessions.delete(did)
    },
  }
}

// Constructs the AT Protocol OAuth client. The state store is a parameter because
// @services/bluesky-accounts owns its storage; DPoP, PAR and discovery live in the SDK and
// @vouchington/oauth-client.
//
// clientMetadata and keyset come from the same getBlueskyClientMetadata()/getBlueskyKeyset()
// singletons the GET /client-metadata.json route uses, so the SDK always signs token requests with
// exactly the key it also advertised publicly.
//
// fetch is bound to the API's egress-routed provider transport so token and PAR requests flow
// through the same egress guardrail as first-party fetches. The member picks the server it talks to,
// so every response is size-limited.
/* no-mistakes: integration=bluesky */
export async function createBlueskyOAuthClient(
  stateStore: NodeSavedStateStore,
  operationSignal?: AbortSignal,
): Promise<NodeOAuthClient> {
  const [clientMetadata, keyset] = await Promise.all([
    getBlueskyClientMetadata(),
    getBlueskyKeyset(),
  ])
  const routedFetch = apiEgressProxyTransport.getRoutedFetch('bluesky_oauth_enabled')
  return createAtprotoOAuthClient({
    clientMetadata,
    keyset,
    stateStore,
    sessionStore: createInMemorySessionStore(),
    fetch: async (input, init) => limitResponseSize(await routedFetch(input, init)),
    operationSignal,
  })
}

import { createBlueskyOAuthClient, type NodeOAuthClient } from '@modules/bluesky-oauth'
import { BlueskyStateStore } from './state-store.mts'

let clientPromise: Promise<NodeOAuthClient> | undefined

// Constructs the AT Protocol OAuth client with this package's Valkey-backed state store. Beginning
// a flow uses one memoized client. A callback passes its own deadline and gets its own client, so
// the tokens it receives are held only by that operation.
export function getBlueskyOAuthClient(operationSignal?: AbortSignal): Promise<NodeOAuthClient> {
  if (operationSignal) return createBlueskyOAuthClient(new BlueskyStateStore(), operationSignal)
  clientPromise ??= createBlueskyOAuthClient(new BlueskyStateStore())
  return clientPromise
}

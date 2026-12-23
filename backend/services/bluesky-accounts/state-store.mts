import {
  consumeAuthenticationChallenge,
  putAuthenticationChallenge,
  readAuthenticationChallenge,
} from '@services/authentication-challenges'
import { decryptSecret, encryptSecret } from '@modules/token-secrets'
import type { NodeSavedState, NodeSavedStateStore } from '@modules/bluesky-oauth'
import { BLUESKY_OAUTH_STATE_TTL_SECONDS } from './lifecycle-constants.mts'

/**
 * Holds what one Bluesky sign-in needs when the person comes back: the PKCE verifier and the DPoP
 * private key. The SDK reads the entry and then deletes it. It is encrypted because it holds a
 * private key, and the purpose includes the state key so that an entry only decrypts as itself.
 */
export class BlueskyStateStore implements NodeSavedStateStore {
  async get(key: string): Promise<NodeSavedState | undefined> {
    const encrypted = await readAuthenticationChallenge(challengeKey(key))
    if (encrypted === null) return undefined
    return JSON.parse(decryptSecret(encrypted, challengeKey(key))) as NodeSavedState
  }

  async set(key: string, value: NodeSavedState): Promise<void> {
    await putAuthenticationChallenge(
      challengeKey(key),
      encryptSecret(JSON.stringify(value), challengeKey(key)),
      BLUESKY_OAUTH_STATE_TTL_SECONDS,
    )
  }

  async del(key: string): Promise<void> {
    await consumeAuthenticationChallenge(challengeKey(key))
  }
}

function challengeKey(key: string): string {
  return `bluesky-oauth-state:${key}`
}

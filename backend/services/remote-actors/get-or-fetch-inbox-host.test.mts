import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  fetchWithTimeoutResult,
  makeJsonResponse,
  VALID_REMOTE_ACTOR_PUBLIC_KEY_PEM,
} from '@voucha/test-helpers/remote-actor-fixtures'
import { getOrFetchRemoteActorByKeyId, getRemoteActorByKeyId } from './get-or-fetch.mts'

// Looks up an actor whose document names the given inboxes.
function lookUp(inbox: (actorUri: string) => string, sharedInbox?: string) {
  const actorUri = `https://remote.example/users/${randomUUID()}`
  const keyId = `${actorUri}#main-key`
  const document = {
    id: actorUri,
    inbox: inbox(actorUri),
    endpoints: { sharedInbox },
    publicKey: { id: keyId, publicKeyPem: VALID_REMOTE_ACTOR_PUBLIC_KEY_PEM },
  }
  const actor = getOrFetchRemoteActorByKeyId(keyId, {
    validateUrl: async () => [{ address: '93.184.216.34', family: 4 }],
    fetchWithTimeout: async () => fetchWithTimeoutResult(makeJsonResponse(document)),
  })
  return { keyId, actorUri, actor }
}

describe('remote actor inbox host', () => {
  it('refuses an actor whose inbox is on another host', async () => {
    const { keyId, actor } = lookUp(() => 'https://victim.example/inbox')

    await expect(actor).rejects.toMatchObject({ status: 422 })
    expect(await getRemoteActorByKeyId(keyId)).toBeNull()
  })

  it('ignores a shared inbox on another host and keeps the actor inbox', async () => {
    const { actorUri, actor } = lookUp(uri => `${uri}/inbox`, 'https://victim.example/inbox')

    expect(await actor).toMatchObject({ inbox_url: `${actorUri}/inbox`, shared_inbox_url: null })
  })
})

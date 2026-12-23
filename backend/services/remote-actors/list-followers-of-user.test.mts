import { describe, it, expect } from 'vitest'
import { createTestUserDirect } from '@voucha/test-helpers'
import { getEntityRelationMetadataOrThrow, upsertEntityRelation } from '@services/entity-relations'
import { listRemoteFollowerInboxPage } from './list-followers-of-user.mts'
import { getOrFetchRemoteActorByKeyId } from './get-or-fetch.mts'
import {
  makeJsonResponse,
  VALID_REMOTE_ACTOR_PUBLIC_KEY_PEM,
} from '@voucha/test-helpers/remote-actor-fixtures'

const randomSuffix = () => Math.random().toString(36).slice(2, 10)

const FOLLOW_RELATION = {
  subjectType: 'remote_actor',
  objectType: 'user',
  predicate: 'follow',
} as const

// Persists a real remote_actors row (via injected fetch deps, no real network call) whose
// actor_uri resolves to `hostname`, then follows `targetUserId` through the same
// upsertEntityRelation write-path the inbox receiver uses. Mirrors createRemoteActorFixture in
// backend/api/activitypub/inbox.test.mts.
async function createFollowingRemoteActor(hostname: string, targetUserId: string) {
  const suffix = randomSuffix()
  const actorUri = `https://${hostname}/users/actor-${suffix}`
  const keyId = `${actorUri}#main-key`
  const fetchWithTimeout = async () => ({
    response: makeJsonResponse({
      id: actorUri,
      inbox: `${actorUri}/inbox`,
      publicKey: {
        id: keyId,
        publicKeyPem: VALID_REMOTE_ACTOR_PUBLIC_KEY_PEM,
      },
    }),
    responseSignal: new AbortController().signal,
  })
  const validateUrl = async () => [{ address: '93.184.216.34', family: 4 as const }]

  const remoteActor = await getOrFetchRemoteActorByKeyId(keyId, { fetchWithTimeout, validateUrl })
  await upsertEntityRelation(
    null,
    getEntityRelationMetadataOrThrow(FOLLOW_RELATION),
    { id: remoteActor.id },
    [{ id: targetUserId }],
    { origin: 'remote' },
  )
  return remoteActor
}

describe('listRemoteFollowerInboxPage', () => {
  it('bounds and orders each page before applying the strict cursor', async () => {
    const user = await createTestUserDirect()
    const actors = await Promise.all([
      createFollowingRemoteActor(`page-a-${randomSuffix()}.example`, user.id),
      createFollowingRemoteActor(`page-b-${randomSuffix()}.example`, user.id),
      createFollowingRemoteActor(`page-c-${randomSuffix()}.example`, user.id),
    ])
    const orderedIds = actors.map(actor => actor.id).toSorted()

    const firstPage = await listRemoteFollowerInboxPage(user.id, null, 2)
    const secondPage = await listRemoteFollowerInboxPage(
      user.id,
      firstPage.at(-1)!.remoteActorId,
      2,
    )

    expect(firstPage.map(row => row.remoteActorId)).toEqual(orderedIds.slice(0, 2))
    expect(secondPage.map(row => row.remoteActorId)).toEqual(orderedIds.slice(2))
    expect(new Set([...firstPage, ...secondPage].map(row => row.inboxUrl))).toEqual(
      new Set(actors.map(actor => actor.inbox_url)),
    )
  })

  it('uses a strict remote-actor cursor', async () => {
    const user = await createTestUserDirect()
    const first = await createFollowingRemoteActor(`first-${randomSuffix()}.example`, user.id)
    const second = await createFollowingRemoteActor(`second-${randomSuffix()}.example`, user.id)
    const ordered = [first, second].toSorted((a, b) => a.id.localeCompare(b.id))

    const page = await listRemoteFollowerInboxPage(user.id, ordered[0]!.id, 501)

    expect(page.map(row => row.remoteActorId)).toEqual([ordered[1]!.id])
  })
})

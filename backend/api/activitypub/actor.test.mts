import { describe, expect, it, vi } from 'vitest'
import * as signatures from '@modules/http-signatures'
import { enableQueryCapture, stopTestQueryCapture } from '@voucha/test-helpers/query-capture'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUserDirect } from '@voucha/test-helpers'
import { getSiteUrl } from '@modules/utils'
import { updateUserFields, getUserDisplayName } from '@services/users'
import {
  getActorKeyId,
  getActorFollowersUri,
  getActorFollowingUri,
  getActorOutboxUri,
  getActorUri,
  getSharedInboxUri,
} from '@modules/activitypub-uris'

async function createFederatedUser() {
  const user = await createTestUserDirect()
  await updateUserFields(user.id, { is_fediverse_federation_enabled: true })
  return user
}

describe('GET /ap/users/:userId', () => {
  it('returns 422 for a non-UUID userId', async () => {
    const request = createRequest()
    await request.get('/ap/users/not-a-uuid').expect(422)
  })

  it('returns 404 for an unknown userId', async () => {
    const request = createRequest()
    await request.get('/ap/users/019514e0-0000-7000-8000-000000000000').expect(404)
  })

  it('returns 404 when the user has not opted into federation', async () => {
    const user = await createTestUserDirect()
    const request = createRequest()
    await request.get(`/ap/users/${user.id}`).expect(404)
  })

  it('returns a Person actor document for a federation-enabled user', async () => {
    const user = await createFederatedUser()
    const request = createRequest()
    const response = await request.get(`/ap/users/${user.id}`).expect(200)

    expect(response.headers['content-type']).toContain('application/activity+json')
    expect(response.body).toMatchObject({
      id: getActorUri(user.id),
      type: 'Person',
      preferredUsername: user.username,
      name: getUserDisplayName(user),
      url: getSiteUrl(`/user/${user.username}`),
      inbox: getSharedInboxUri(),
      outbox: getActorOutboxUri(user.id),
      followers: getActorFollowersUri(user.id),
      following: getActorFollowingUri(user.id),
      endpoints: { sharedInbox: getSharedInboxUri() },
      publicKey: {
        id: getActorKeyId(user.id),
        owner: getActorUri(user.id),
      },
    })
    expect(response.body.publicKey.publicKeyPem).toContain('BEGIN PUBLIC KEY')
  })

  it('reuses the same keypair across repeated fetches', async () => {
    const user = await createFederatedUser()
    const request = createRequest()
    using generate = vi.spyOn(signatures, 'generateRsaSha256KeyPair')
    enableQueryCapture()
    let first
    let initialQueries
    try {
      first = await request.get(`/ap/users/${user.id}`).expect(200)
    } finally {
      initialQueries = stopTestQueryCapture()
    }
    expect(
      initialQueries.filter(query => query.text.includes('/* getOrCreateActorKeyPair */')),
    ).toHaveLength(1)
    expect(generate).toHaveBeenCalledTimes(1)
    generate.mockClear()

    enableQueryCapture()
    let second
    let queries
    try {
      second = await request.get(`/ap/users/${user.id}`).expect(200)
    } finally {
      queries = stopTestQueryCapture()
    }

    expect(generate).not.toHaveBeenCalled()
    expect(queries.some(query => query.text.includes('/* getActorKeyPairRow */'))).toBe(true)
    for (const query of queries) {
      expect(query.text).not.toMatch(/\b(?:INSERT|UPDATE|DELETE|MERGE)\b/i)
    }
    expect(second.body.publicKey.publicKeyPem).toBe(first.body.publicKey.publicKeyPem)
  })
})

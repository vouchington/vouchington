import { insertTestFediverseInstance, setTestRemoteActorFetchedAt } from '@voucha/test-helpers'
import { describe, expect, it, onTestFinished } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createFederatedUser,
  postInbox,
  signInboxRequest,
  signInboxRequestWithContentType,
} from '@voucha/test-helpers/activitypub-inbox-api-requests'
import { getActorUri } from '@modules/activitypub-uris'
import { generateRsaSha256KeyPair } from '@modules/http-signatures'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  isActivityPubInboxSenderRateLimited,
  recordActivityPubInboxSenderDelivery,
  routeRateLimitConfig,
} from '@services/route-rate-limits'
import {
  createRemoteActorFixture,
  randomSuffix,
} from '@voucha/test-helpers/api/activitypub/inbox.fixtures'

function followBody(actorUri: string): string {
  return JSON.stringify({
    id: `${actorUri}/activities/${randomSuffix()}`,
    type: 'Follow',
    actor: actorUri,
    object: 'https://example.invalid/does-not-matter',
  })
}

describe('POST /ap/inbox', () => {
  it('does not charge an invalid signature against the sender allowance', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(routeRateLimitConfig, {
        activitypub_inbox_max_requests: 1,
        activitypub_inbox_window_seconds: 60,
      }),
    )
    const { hostname, actorUri, keyId, privateKeyPem } = await createRemoteActorFixture()
    const body = JSON.stringify({
      id: `${actorUri}/activities/${randomSuffix()}`,
      type: 'Follow',
      actor: actorUri,
      object: 'https://example.invalid/not-a-user',
    })

    await postInbox(signInboxRequest(body, keyId, privateKeyPem))
      .send(`${body} `)
      .expect(401)

    expect(await isActivityPubInboxSenderRateLimited(hostname)).toBe(false)
    await postInbox(signInboxRequest(body, keyId, privateKeyPem))
      .send(body)
      .expect(202)
    expect(await recordActivityPubInboxSenderDelivery(hostname)).toBe(true)
  })

  it('returns the configured Retry-After before fetching an approved sender actor', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(routeRateLimitConfig, {
        activitypub_inbox_max_requests: 1,
        activitypub_inbox_window_seconds: 37,
      }),
    )
    const hostname = `limited-${randomSuffix()}.example`
    const actorUri = `https://${hostname}/users/not-cached`
    const keyId = `${actorUri}#main-key`
    const { privateKeyPem } = generateRsaSha256KeyPair()
    await recordActivityPubInboxSenderDelivery(hostname)
    await recordActivityPubInboxSenderDelivery(hostname)
    const body = JSON.stringify({
      id: `${actorUri}/activities/${randomSuffix()}`,
      type: 'Follow',
      actor: actorUri,
      object: 'https://example.invalid/not-a-user',
    })

    const response = await postInbox(signInboxRequest(body, keyId, privateKeyPem))
      .send(body)
      .expect(429)

    expect(response.headers['retry-after']).toBe('37')
  })

  it('rejects a delivery that crosses the sender limit after signature verification', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(routeRateLimitConfig, {
        activitypub_inbox_max_requests: 1,
        activitypub_inbox_window_seconds: 41,
      }),
    )
    const { hostname, actorUri, keyId, privateKeyPem } = await createRemoteActorFixture()
    await recordActivityPubInboxSenderDelivery(hostname)
    const body = JSON.stringify({
      id: `${actorUri}/activities/${randomSuffix()}`,
      type: 'Follow',
      actor: actorUri,
      object: 'https://example.invalid/not-a-user',
    })

    const response = await postInbox(signInboxRequest(body, keyId, privateKeyPem))
      .send(body)
      .expect(429)

    expect(response.headers['retry-after']).toBe('41')
  })

  it('returns 401 when signature headers are missing', async () => {
    await createRequest()
      .post('/ap/inbox')
      .set('Content-Type', 'application/activity+json')
      .send(JSON.stringify({ id: 'x', type: 'Follow', actor: 'https://remote.example/users/x' }))
      .expect(401)
  })

  it('returns 403 without charging a blocked server', async () => {
    const { hostname, actorUri, keyId, privateKeyPem } = await createRemoteActorFixture()
    await insertTestFediverseInstance(hostname, 'blocked')
    const body = followBody(actorUri)

    await postInbox(signInboxRequest(body, keyId, privateKeyPem))
      .send(body)
      .expect(403)
    expect(await isActivityPubInboxSenderRateLimited(hostname)).toBe(false)
  })

  it('returns 401 before fetching an unknown actor when the body digest is mismatched', async () => {
    const { actorUri, keyId, privateKeyPem } = await createRemoteActorFixture()
    const unknownKeyId = `${keyId}-${randomSuffix()}`
    const body = JSON.stringify({
      id: `${actorUri}/activities/${randomSuffix()}`,
      type: 'Follow',
      actor: actorUri,
      object: 'https://example.invalid/does-not-matter',
    })
    const signature = signInboxRequest(body, unknownKeyId, privateKeyPem)

    // The key is intentionally unknown. A 401 proves the common digest preflight rejected the
    // tampered bytes before either delivery mode could fetch that actor.
    await postInbox(signature).send(`${body} `).expect(401)
  })

  it('returns 401 when the activity actor does not match the signing actor (spoof)', async () => {
    const { actorUri, keyId, privateKeyPem } = await createRemoteActorFixture()
    const body = JSON.stringify({
      id: `${actorUri}/activities/${randomSuffix()}`,
      type: 'Follow',
      actor: 'https://attacker.example/users/mallory',
      object: 'https://example.invalid/does-not-matter',
    })

    await postInbox(signInboxRequest(body, keyId, privateKeyPem))
      .send(body)
      .expect(401)
  })

  it('accepts a validly signed Follow for queued processing (202)', async () => {
    const { actorUri, keyId, privateKeyPem } = await createRemoteActorFixture()
    const user = await createFederatedUser()
    const body = JSON.stringify({
      id: `${actorUri}/activities/${randomSuffix()}`,
      type: 'Follow',
      actor: actorUri,
      object: getActorUri(user.id),
    })

    const response = await postInbox(signInboxRequest(body, keyId, privateKeyPem))
      .send(body)
      .expect(202)

    expect(response.body).toEqual({ received: true })
  })

  it('accepts a Follow whose signature additionally covers content-type (Mastodon-style)', async () => {
    const { actorUri, keyId, privateKeyPem } = await createRemoteActorFixture()
    const user = await createFederatedUser()
    const body = JSON.stringify({
      id: `${actorUri}/activities/${randomSuffix()}`,
      type: 'Follow',
      actor: actorUri,
      object: getActorUri(user.id),
    })
    const contentType = 'application/activity+json'

    const response = await postInbox(
      signInboxRequestWithContentType(body, keyId, privateKeyPem, contentType),
    )
      .send(body)
      .expect(202)

    expect(response.body).toEqual({ received: true })
  })

  it('acknowledges a replayed signed request without creating a second job', async () => {
    const { actorUri, keyId, privateKeyPem } = await createRemoteActorFixture()
    const user = await createFederatedUser()
    const body = JSON.stringify({
      id: `${actorUri}/activities/${randomSuffix()}`,
      type: 'Follow',
      actor: actorUri,
      object: getActorUri(user.id),
    })
    const signature = signInboxRequest(body, keyId, privateKeyPem)

    await postInbox(signature).send(body).expect(202)
    const replay = await postInbox(signature).send(body).expect(202)

    expect(replay.body).toEqual({ received: true })
  })

  it.each([
    ['a post', (actorUri: string) => ({ type: 'Create', object: { id: `${actorUri}/1` } })],
    ['a deleted post', (actorUri: string) => ({ type: 'Delete', object: `${actorUri}/1` })],
  ])('acknowledges %s without checking or queueing it', async (_, activity) => {
    const { actorUri, keyId } = await createRemoteActorFixture()
    const body = JSON.stringify({
      id: `${actorUri}/activities/${randomSuffix()}`,
      actor: actorUri,
      ...activity(actorUri),
    })
    // A key that does not match would be refused if the delivery were processed at all.
    const signature = signInboxRequest(body, keyId, generateRsaSha256KeyPair().privateKeyPem)

    await postInbox(signature).send(body).expect(202)
  })

  describe('account deletion', () => {
    const deletionBody = (actorUri: string) =>
      JSON.stringify({
        id: `${actorUri}#delete`,
        type: 'Delete',
        actor: actorUri,
        object: actorUri,
      })

    it('acknowledges the deletion of an account we never stored', async () => {
      const actorUri = `https://unknown-${randomSuffix()}.example/users/gone`
      const body = deletionBody(actorUri)
      const { privateKeyPem } = generateRsaSha256KeyPair()

      await postInbox(signInboxRequest(body, `${actorUri}#main-key`, privateKeyPem))
        .send(body)
        .expect(202)
    })

    it('checks a stored account against its last known key, however old', async () => {
      const { actorUri, keyId, privateKeyPem } = await createRemoteActorFixture()
      await setTestRemoteActorFetchedAt(actorUri, new Date(Date.now() - 30 * 24 * 3_600_000))
      const body = deletionBody(actorUri)

      await postInbox(signInboxRequest(body, keyId, generateRsaSha256KeyPair().privateKeyPem))
        .send(body)
        .expect(401)
      await postInbox(signInboxRequest(body, keyId, privateKeyPem))
        .send(body)
        .expect(202)
    })
  })
})

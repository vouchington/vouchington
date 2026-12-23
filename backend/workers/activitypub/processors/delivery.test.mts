import { describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { Worker } from 'glide-mq'
import { UnrecoverableError } from '@vouchington/queue-errors'
import { getActorKeyId, getActorUri } from '@modules/activitypub-uris'
import { getOrCreateActorKeyPair } from '@services/ap-actor-keys'
import { createTestUserDirect, insertTestFediverseInstance } from '@voucha/test-helpers'
import { createFederatedUser } from '@voucha/test-helpers/ap-inbox-activity-fixtures'
import {
  isCapturedActivityPubRequestSigned,
  stubActivityPubSocketForTest,
} from '@voucha/test-helpers/activitypub-outbound-fixtures'
import { observePostgresReadRoutingForTest } from '@voucha/test-helpers/postgres-read-routing'
import type { DeliverActivityData } from '@queues/activitypub/enqueues/delivery'
import { deliverActivity } from './delivery.mts'

const INBOX_URL = 'https://a.example/inbox'

// A federated local user, with or without an actor keypair, accepting one remote Follow.
async function acceptScene({ withKeypair = true } = {}) {
  const source = await createFederatedUser()
  const keyPair = withKeypair ? await getOrCreateActorKeyPair(source.id) : null
  const accept: DeliverActivityData = {
    activityId: randomUUID(),
    activityType: 'Accept',
    sourceUserId: source.id,
    inboxUrl: INBOX_URL,
    followActivityId: 'https://a.example/activities/follow',
    followActorUri: 'https://a.example/users/follower',
  }
  return { source, keyPair, accept }
}

describe('deliverActivity', () => {
  it('drops the job without throwing when the source had federation disabled after the job was enqueued', async () => {
    const captured = stubActivityPubSocketForTest()
    const { accept } = await acceptScene()
    const disabledSource = await createTestUserDirect()

    const result = await deliverActivity({ ...accept, sourceUserId: disabledSource.id })

    expect(result).toEqual({ delivered: false, reason: 'federation-disabled' })
    expect(captured).toEqual([])
  })

  it('sends nothing to a server that was blocked after the job was enqueued', async () => {
    const captured = stubActivityPubSocketForTest()
    const { accept } = await acceptScene()
    const hostname = `blocked-${randomUUID()}.example`
    await insertTestFediverseInstance(hostname, 'blocked')

    expect(await deliverActivity({ ...accept, inboxUrl: `https://${hostname}/inbox` })).toEqual({
      delivered: false,
      reason: 'server-blocked',
    })
    expect(captured).toEqual([])
  })

  it('drops the job without throwing when the sender has no actor keypair', async () => {
    const captured = stubActivityPubSocketForTest()
    const { accept } = await acceptScene({ withKeypair: false })

    expect(await deliverActivity(accept)).toEqual({
      delivered: false,
      reason: 'missing-actor-keypair',
    })
    expect(captured).toEqual([])
  })

  it('reads the opt-in and actor key on primary, then signs and delivers to the inbox', async () => {
    const captured = stubActivityPubSocketForTest()
    const { source, keyPair, accept } = await acceptScene()
    const routing = await observePostgresReadRoutingForTest()
    try {
      expect(await routing.run(() => deliverActivity(accept))).toEqual({ delivered: true })
      // The third remembers the server, for the day the member leaves.
      expect(routing.primaryAcquisitions()).toBe(3)
      // Only the server block check may lag: a late block costs one more delivery.
      expect(routing.replicaAcquisitions()).toBe(1)
    } finally {
      await routing.close()
    }

    expect(captured).toHaveLength(1)
    const request = captured[0]!
    expect(request.url).toBe(INBOX_URL)
    expect(JSON.parse(request.body)).toMatchObject({
      type: 'Accept',
      actor: getActorUri(source.id),
      object: { id: accept.followActivityId, type: 'Follow' },
    })
    expect(request.headers.signature).toContain(`keyId="${getActorKeyId(source.id)}"`)
    expect(isCapturedActivityPubRequestSigned(request, keyPair!.public_key_pem)).toBe(true)
  })

  it('converts a permanent 4xx delivery failure to UnrecoverableError', async () => {
    stubActivityPubSocketForTest(() => new Response('gone', { status: 410 }))
    const { accept } = await acceptScene()

    await expect(deliverActivity(accept)).rejects.toBeInstanceOf(UnrecoverableError)
  })

  it('rethrows a retryable 5xx delivery failure as-is', async () => {
    stubActivityPubSocketForTest(() => new Response('unavailable', { status: 503 }))
    const { accept } = await acceptScene()

    const thrown: unknown = await deliverActivity(accept).catch((err: unknown) => err)

    expect(thrown).not.toBeInstanceOf(UnrecoverableError)
    expect(thrown).toMatchObject({ status: 503 })
  })

  it('requeues a 429 for the remote Retry-After through the real delivery request', async () => {
    stubActivityPubSocketForTest(
      () => new Response('slow down', { status: 429, headers: { 'Retry-After': '120' } }),
    )
    const { accept } = await acceptScene()

    const thrown: unknown = await deliverActivity(accept).catch((err: unknown) => err)

    expect(thrown).toMatchObject({
      name: 'RateLimitError',
      delayMs: 120_000,
      cause: { status: 429, retryAfterMs: 120_000 },
    })
  })

  it('keeps a 429 that names no wait on the bounded attempt path', async () => {
    stubActivityPubSocketForTest(() => new Response('slow down', { status: 429 }))
    const { accept } = await acceptScene()

    const thrown: unknown = await deliverActivity(accept).catch((err: unknown) => err)

    expect(thrown).not.toBeInstanceOf(Worker.RateLimitError)
    expect(thrown).toMatchObject({ status: 429, retryAfterMs: null })
  })
})

import { describe, expect, it, vi } from 'vitest'
import { deliverActivity } from '../processors/delivery.mts'
import { getOrCreateActorKeyPair } from '@services/ap-actor-keys'
import '@services/bookmarks'
import { getOrFetchRemoteActorByKeyId } from '@services/remote-actors'
import { updateUserFields } from '@services/users'
import { recordAndDispatchInboundActivity } from '@services/ap-inbox-activities'
import { backgroundQueue as activitypub } from '@voucha/test-helpers/shared-background-queue'
import { ACTIVITYPUB_DELIVER_ACTIVITY_JOB } from '@queues/background/enqueues/activitypub-jobs'
import type { DeliverActivityData } from '@queues/activitypub/enqueues/delivery'
import { getActorUri } from '@modules/activitypub-uris'
import { generateRsaSha256KeyPair } from '@modules/http-signatures'
import { createTestUserDirect, readAllQueueJobs } from '@voucha/test-helpers'
import {
  isCapturedActivityPubRequestSigned,
  stubActivityPubSocketForTest,
} from '@voucha/test-helpers/activitypub-outbound-fixtures'

vi.mock<typeof import('glide-mq')>(import('glide-mq'), importOriginal => importOriginal())

const randomSuffix = () => Math.random().toString(36).slice(2, 10)

function makeJsonResponse(body: unknown, status = 200): Response {
  const bytes = new TextEncoder().encode(JSON.stringify(body))
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes)
      controller.close()
    },
  })
  return new Response(stream, { status })
}

async function createFederatedUser() {
  const user = await createTestUserDirect()
  await updateUserFields(user.id, { is_fediverse_federation_enabled: true })
  return user
}

// Sets up a remote actor following `userId`, the same way a real remote server's Follow would:
// through the real inbound receiver, recordAndDispatchInboundActivity, with a real, fetched remote_actors
// row (with a real inbox_url), instead of hand-inserting fixture rows that bypass the receiver.
async function createRemoteFollowerOf(userId: string) {
  const hostname = `e2e-remote-${randomSuffix()}.example`
  const actorUri = `https://${hostname}/users/follower-${randomSuffix()}`
  const keyId = `${actorUri}#main-key`
  const remoteActor = await getOrFetchRemoteActorByKeyId(keyId, {
    fetchWithTimeout: vi.fn<VitestLooseMock>().mockResolvedValueOnce({
      response: makeJsonResponse({
        id: actorUri,
        inbox: `${actorUri}/inbox`,
        publicKey: {
          id: keyId,
          publicKeyPem: generateRsaSha256KeyPair().publicKeyPem,
        },
      }),
      responseSignal: new AbortController().signal,
    }),
    validateUrl: vi
      .fn<VitestLooseMock>()
      .mockResolvedValue([{ address: '93.184.216.34', family: 4 }]),
  })

  const { postCommitEnqueue } = await recordAndDispatchInboundActivity(remoteActor, {
    id: `${actorUri}/activities/${randomSuffix()}`,
    type: 'Follow',
    actor: remoteActor.actor_uri,
    object: getActorUri(userId),
    signedAt: new Date(),
  })
  await postCommitEnqueue

  return remoteActor
}

async function ownedActivityJobs(sourceUserId: string) {
  return (await readAllQueueJobs(activitypub)).filter(
    job =>
      job.name === ACTIVITYPUB_DELIVER_ACTIVITY_JOB.name &&
      (job.data as DeliverActivityData).sourceUserId === sourceUserId,
  )
}

// The real chain end to end: a remote Follow through the inbound receiver -> the real glide-mq
// queue -> the real deliverActivity processor -> a signature verifiable against the followed user's
// real actor keypair. Only the network socket is stubbed; every other layer is production code.
describe('ActivityPub Follow and Accept round trip', () => {
  it('answers a Follow received through the inbound receiver with one signed Accept', async () => {
    const targetUser = await createFederatedUser()
    try {
      const { public_key_pem: publicKeyPem } = await getOrCreateActorKeyPair(targetUser.id)
      const remoteFollower = await createRemoteFollowerOf(targetUser.id)
      const jobs = await ownedActivityJobs(targetUser.id)
      expect(jobs).toHaveLength(1)

      const captured = stubActivityPubSocketForTest()
      expect(await deliverActivity(jobs[0]!.data as DeliverActivityData)).toEqual({
        delivered: true,
      })

      expect(captured).toHaveLength(1)
      expect(captured[0]!.url).toBe(remoteFollower.inbox_url)
      expect(isCapturedActivityPubRequestSigned(captured[0]!, publicKeyPem)).toBe(true)
      expect(JSON.parse(captured[0]!.body)).toMatchObject({
        type: 'Accept',
        actor: getActorUri(targetUser.id),
        object: { type: 'Follow', actor: remoteFollower.actor_uri },
      })
    } finally {
      await Promise.all((await ownedActivityJobs(targetUser.id)).map(job => job.remove()))
    }
  })
})

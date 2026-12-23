import { describe, it, expect } from 'vitest'
import { dispatchInboundActivity } from './dispatch-activity.mts'
import {
  createRemoteActorFixture,
  createFederatedUser,
} from '@voucha/test-helpers/ap-inbox-activity-fixtures'
import type { RemoteActorRow } from '@services/remote-actors'
import { getEntityRelations } from '@services/entity-relations'
import { getActorUri } from '@modules/activitypub-uris'
import { createTestUserDirect } from '@voucha/test-helpers'
import { ANONYMOUS_ENTITY_RELATION_VIEWER } from '@services/entity-relations/viewer'

const randomSuffix = () => Math.random().toString(36).slice(2, 10)

async function hasFollowRelation(remoteActor: RemoteActorRow, userId: string): Promise<boolean> {
  const relations = await getEntityRelations('remote_actor', remoteActor.id, 'follow', 'user', {
    viewer: ANONYMOUS_ENTITY_RELATION_VIEWER,
  })
  return relations.some(relation => relation.object_id === userId)
}

describe('dispatchInboundActivity', () => {
  it('removes the follow relation for an Undo(Follow) activity', async () => {
    const remoteActor = await createRemoteActorFixture()
    const user = await createFederatedUser()
    const followId = `https://remote.example/activities/${randomSuffix()}`
    await dispatchInboundActivity(remoteActor, {
      id: followId,
      type: 'Follow',
      actor: remoteActor.actor_uri,
      object: getActorUri(user.id),
    })
    expect(await hasFollowRelation(remoteActor, user.id)).toBe(true)

    await dispatchInboundActivity(remoteActor, {
      id: `https://remote.example/activities/${randomSuffix()}`,
      type: 'Undo',
      actor: remoteActor.actor_uri,
      object: { id: followId, type: 'Follow', object: getActorUri(user.id) },
    })

    expect(await hasFollowRelation(remoteActor, user.id)).toBe(false)
  })

  it('ends every follow of a deleted account and ignores a replayed Follow', async () => {
    const [remoteActor, otherActor] = [
      await createRemoteActorFixture(),
      await createRemoteActorFixture(),
    ]
    const users = [await createFederatedUser(), await createFederatedUser()]
    const follow = (actor: RemoteActorRow, userId: string) => ({
      id: `${actor.actor_uri}/follows/${userId}`,
      type: 'Follow',
      actor: actor.actor_uri,
      object: getActorUri(userId),
    })
    for (const user of users)
      await dispatchInboundActivity(remoteActor, follow(remoteActor, user.id))
    await dispatchInboundActivity(otherActor, follow(otherActor, users[0]!.id))

    await dispatchInboundActivity(remoteActor, {
      id: `${remoteActor.actor_uri}#delete`,
      type: 'Delete',
      actor: remoteActor.actor_uri,
      object: remoteActor.actor_uri,
    })
    await dispatchInboundActivity(remoteActor, follow(remoteActor, users[0]!.id))

    for (const user of users) expect(await hasFollowRelation(remoteActor, user.id)).toBe(false)
    expect(await hasFollowRelation(otherActor, users[0]!.id)).toBe(true)
  })

  it('keeps a later Follow cycle active when the old activity and Undo replay', async () => {
    const remoteActor = await createRemoteActorFixture()
    const user = await createFederatedUser()
    const firstId = `https://remote.example/activities/${randomSuffix()}`
    const secondId = `https://remote.example/activities/${randomSuffix()}`
    const first = {
      id: firstId,
      type: 'Follow',
      actor: remoteActor.actor_uri,
      object: getActorUri(user.id),
    }
    const undo = {
      id: `https://remote.example/activities/${randomSuffix()}`,
      type: 'Undo',
      actor: remoteActor.actor_uri,
      object: { id: firstId, type: 'Follow', object: getActorUri(user.id) },
    }
    await dispatchInboundActivity(remoteActor, first)
    await dispatchInboundActivity(remoteActor, undo)
    await dispatchInboundActivity(remoteActor, { ...first, id: secondId })
    await dispatchInboundActivity(remoteActor, first)
    await dispatchInboundActivity(remoteActor, undo)
    expect(await hasFollowRelation(remoteActor, user.id)).toBe(true)
  })

  it('does not let another actor reuse an existing Follow activity id', async () => {
    const firstActor = await createRemoteActorFixture()
    const secondActor = await createRemoteActorFixture()
    const user = await createFederatedUser()
    const id = `https://remote.example/activities/${randomSuffix()}`

    await dispatchInboundActivity(firstActor, {
      id,
      type: 'Follow',
      actor: firstActor.actor_uri,
      object: getActorUri(user.id),
    })
    await expect(
      dispatchInboundActivity(secondActor, {
        id,
        type: 'Follow',
        actor: secondActor.actor_uri,
        object: getActorUri(user.id),
      }),
    ).rejects.toThrow('ActivityPub Follow id belongs to another actor or target')

    expect(await hasFollowRelation(firstActor, user.id)).toBe(true)
    expect(await hasFollowRelation(secondActor, user.id)).toBe(false)
  })

  it('does not create a follow relation when the target user has not enabled federation', async () => {
    const remoteActor = await createRemoteActorFixture()
    const user = await createTestUserDirect()

    await dispatchInboundActivity(remoteActor, {
      id: `https://remote.example/activities/${randomSuffix()}`,
      type: 'Follow',
      actor: remoteActor.actor_uri,
      object: getActorUri(user.id),
    })

    expect(await hasFollowRelation(remoteActor, user.id)).toBe(false)
  })

  it('does not create a follow relation when the object is not a local actor URI', async () => {
    const remoteActor = await createRemoteActorFixture()

    await expect(
      dispatchInboundActivity(remoteActor, {
        id: `https://remote.example/activities/${randomSuffix()}`,
        type: 'Follow',
        actor: remoteActor.actor_uri,
        object: 'https://other-remote.example/users/bob',
      }),
    ).resolves.toBeUndefined()
  })

  // Guards against a Postgres invalid-input-syntax error surfacing from an attacker-controlled
  // non-UUID segment in an inbound Follow's `object` — see resolveFederatedTargetUserId.
  it('does not create a follow relation when the local actor URI segment is not UUID-shaped', async () => {
    const remoteActor = await createRemoteActorFixture()

    await expect(
      dispatchInboundActivity(remoteActor, {
        id: `https://remote.example/activities/${randomSuffix()}`,
        type: 'Follow',
        actor: remoteActor.actor_uri,
        object: getActorUri('not-a-uuid'),
      }),
    ).resolves.toBeUndefined()
  })

  it.each(['Announce', 'Create', 'Like'])('ignores %s and its Undo', async type => {
    const remoteActor = await createRemoteActorFixture()
    const id = `https://remote.example/activities/${randomSuffix()}`
    const object = 'https://voucha.test/api/v1/posts/some-post'

    await expect(
      dispatchInboundActivity(remoteActor, { id, type, actor: remoteActor.actor_uri, object }),
    ).resolves.toBeUndefined()
    await expect(
      dispatchInboundActivity(remoteActor, {
        id: `https://remote.example/activities/${randomSuffix()}`,
        type: 'Undo',
        actor: remoteActor.actor_uri,
        object: { id, type, object },
      }),
    ).resolves.toBeUndefined()
  })
})

import { describe, expect, it } from 'vitest'
import { getPostUri } from '@voucha/test-helpers/activitypub-post-uri'
import { getActorUri } from '@modules/activitypub-uris'
import { getTestApPostLikesTally } from '@voucha/test-helpers/entities/ap-post-likes'
import { getEntityRelationMetadataOrThrow } from '@services/entity-relations'
import {
  createTestPost,
  getEntityRelation,
  withForcedTransactionRollbackForTest,
} from '@voucha/test-helpers'
import { dispatchInboundActivity } from './dispatch-activity.mts'
import { recordInboxActivity } from './record-activity.mts'
import {
  createFederatedUser,
  createRemoteActorFixture,
} from '@voucha/test-helpers/ap-inbox-activity-fixtures'

const randomSuffix = () => Math.random().toString(36).slice(2, 10)
const followRelation = () =>
  getEntityRelationMetadataOrThrow({
    subjectType: 'remote_actor',
    objectType: 'user',
    predicate: 'follow',
  })

describe('inbound ActivityPub transaction rollback', () => {
  it('rolls back a successful Follow write when a later statement aborts', async () => {
    const remoteActor = await createRemoteActorFixture()
    const user = await createFederatedUser()
    const activity = {
      id: `https://remote.example/activities/${randomSuffix()}`,
      type: 'Follow',
      actor: remoteActor.actor_uri,
      object: getActorUri(user.id),
    }

    await expect(
      withForcedTransactionRollbackForTest(async queryOptions => {
        expect(
          await recordInboxActivity(activity.id, activity.type, activity.actor, queryOptions),
        ).toBe(true)
        await dispatchInboundActivity(remoteActor, activity, queryOptions)
      }),
    ).rejects.toThrow('Injected transaction rollback for test')

    const relation = followRelation()
    expect(await getEntityRelation(relation.table_name, remoteActor.id, user.id)).toEqual([])
    expect(await recordInboxActivity(activity.id, activity.type, activity.actor)).toBe(true)
  })

  it('rolls back Undo(Follow) and its marker when a later statement aborts', async () => {
    const remoteActor = await createRemoteActorFixture()
    const user = await createFederatedUser()
    const relation = followRelation()
    const followId = `https://remote.example/activities/${randomSuffix()}`
    await dispatchInboundActivity(remoteActor, {
      id: followId,
      type: 'Follow',
      actor: remoteActor.actor_uri,
      object: getActorUri(user.id),
    })
    const activity = {
      id: `https://remote.example/activities/${randomSuffix()}`,
      type: 'Undo',
      actor: remoteActor.actor_uri,
      object: { id: followId, type: 'Follow', object: getActorUri(user.id) },
    }

    await expect(
      withForcedTransactionRollbackForTest(async queryOptions => {
        await recordInboxActivity(activity.id, activity.type, activity.actor, queryOptions)
        await dispatchInboundActivity(remoteActor, activity, queryOptions)
      }),
    ).rejects.toThrow('Injected transaction rollback for test')

    const rows = await getEntityRelation(relation.table_name, remoteActor.id, user.id)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ deleted_at: null })
    expect(await recordInboxActivity(activity.id, activity.type, activity.actor)).toBe(true)
  })

  it('rolls back Like and its marker when a later statement aborts', async () => {
    const remoteActor = await createRemoteActorFixture()
    const post = await createTestPost()
    const activity = {
      id: `https://remote.example/activities/${randomSuffix()}`,
      type: 'Like',
      actor: remoteActor.actor_uri,
      object: getPostUri(post.id),
    }

    await expect(
      withForcedTransactionRollbackForTest(async queryOptions => {
        await recordInboxActivity(activity.id, activity.type, activity.actor, queryOptions)
        await dispatchInboundActivity(remoteActor, activity, queryOptions)
      }),
    ).rejects.toThrow('Injected transaction rollback for test')

    expect(await getTestApPostLikesTally(post.id)).toBeNull()
    expect(await recordInboxActivity(activity.id, activity.type, activity.actor)).toBe(true)
  })

  it('rolls back Undo(Like) and its marker when a later statement aborts', async () => {
    const remoteActor = await createRemoteActorFixture()
    const post = await createTestPost()
    const likeId = `https://remote.example/activities/${randomSuffix()}`
    await dispatchInboundActivity(remoteActor, {
      id: likeId,
      type: 'Like',
      actor: remoteActor.actor_uri,
      object: getPostUri(post.id),
    })
    const activity = {
      id: `https://remote.example/activities/${randomSuffix()}`,
      type: 'Undo',
      actor: remoteActor.actor_uri,
      object: { id: likeId, type: 'Like', object: getPostUri(post.id) },
    }

    await expect(
      withForcedTransactionRollbackForTest(async queryOptions => {
        await recordInboxActivity(activity.id, activity.type, activity.actor, queryOptions)
        await dispatchInboundActivity(remoteActor, activity, queryOptions)
      }),
    ).rejects.toThrow('Injected transaction rollback for test')

    expect(await getTestApPostLikesTally(post.id)).toEqual({
      activitypub_likes_score: 1,
      activitypub_likes_count: 1,
    })
    expect(await recordInboxActivity(activity.id, activity.type, activity.actor)).toBe(true)
  })
})

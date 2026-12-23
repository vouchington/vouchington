import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createRemoteActorFixture } from '@voucha/test-helpers/ap-inbox-activity-fixtures'
import { withPostgresTransactionForTest } from '@voucha/test-helpers/postgres-transaction'
import {
  createUndoActorTargetForTest,
  hasActiveUndoActorEdgeForTest,
  readUndoActorIdentityFactsForTest,
} from '@voucha/test-helpers/activitypub-undo-actor-identities'
import { dispatchInboundActivity } from './dispatch-activity.mts'

const activityUri = () => `https://remote.example/activities/${randomUUID()}`

describe('actor-bound unseen Undo target binding', () => {
  it('keeps an actor-bound unseen Follow fixed to its original target', async () => {
    const actor = await createRemoteActorFixture()
    const ownedActorIds = [actor.id]
    const target = await createUndoActorTargetForTest()
    const otherTarget = await createUndoActorTargetForTest()
    const id = activityUri()
    await withPostgresTransactionForTest(async query => {
      await dispatchInboundActivity(
        actor,
        {
          id: activityUri(),
          type: 'Undo',
          actor: actor.actor_uri,
          object: { id, type: 'Follow', object: target.uri },
        },
        { query },
      )
      const [before] = await readUndoActorIdentityFactsForTest(query, id, ownedActorIds)
      const retarget = dispatchInboundActivity(
        actor,
        {
          id,
          type: 'Follow',
          actor: actor.actor_uri,
          object: otherTarget.uri,
        },
        { query },
      )
      const [outcome] = await Promise.allSettled([retarget])
      expect(outcome).toMatchObject({
        status: 'rejected',
        reason: { message: 'ActivityPub Follow id belongs to another actor or target' },
      })
      expect(await readUndoActorIdentityFactsForTest(query, id, ownedActorIds)).toEqual([before])
      expect(await hasActiveUndoActorEdgeForTest(query, actor.id, otherTarget.id)).toBe(false)
      await dispatchInboundActivity(
        actor,
        {
          id,
          type: 'Follow',
          actor: actor.actor_uri,
          object: target.uri,
        },
        { query },
      )
      const [confirmed] = await readUndoActorIdentityFactsForTest(query, id, ownedActorIds)
      expect(confirmed).toMatchObject({
        id: before!.id,
        targetId: target.id,
        terminalAt: before!.terminalAt,
      })
      expect(confirmed!.confirmedAt).not.toBeNull()
      expect(await hasActiveUndoActorEdgeForTest(query, actor.id, target.id)).toBe(false)
    })
  })
})

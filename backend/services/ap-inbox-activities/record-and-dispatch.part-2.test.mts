import { randomUUID } from 'node:crypto'
import { describe, it, expect } from 'vitest'
import {
  getEntityRelationMetadataOrThrow,
  softDeleteEntityRelation,
  upsertEntityRelation,
} from '@services/entity-relations'
import {
  beginTransaction,
  getEntityRelation,
  insertFederationInboxReplayForTest,
} from '@voucha/test-helpers'
import {
  createRemoteActorFixture,
  createFederatedUser,
} from '@voucha/test-helpers/ap-inbox-activity-fixtures'
import { getMinUuidv7ForDate } from '@modules/utils'
import { waitForContendingWrite } from '@voucha/test-helpers/commit-during-write'
import { cleanupActivityPubReplayLedgerForTest } from '@voucha/test-helpers/federation-retention-scopes'
import { withCommittedPostgresTransactionForTest } from '@voucha/test-helpers/postgres-transaction'
import { recordInboxActivity } from './record-activity.mts'
import {
  recordAndDispatchInboundActivity,
  recordAndDispatchInboundActivityInTransaction,
} from './record-and-dispatch.mts'

describe('recordAndDispatchInboundActivity activity id host', () => {
  it("refuses another host's activity id and leaves it free for its owner", async () => {
    const remoteActor = await createRemoteActorFixture()
    const victimActivityId = `https://victim-${randomUUID()}.example/activities/1`

    await expect(
      recordAndDispatchInboundActivity(remoteActor, {
        id: victimActivityId,
        type: 'Create',
        actor: remoteActor.actor_uri,
        object: { type: 'Note' },
        signedAt: new Date(),
      }),
    ).rejects.toMatchObject({ status: 400 })

    expect(
      await recordInboxActivity(victimActivityId, 'Create', 'https://victim.example/users/a'),
    ).toBe(true)
  })
})

describe('recordAndDispatchInboundActivity during ledger cleanup', () => {
  it('rejects a replay that waited on the deletion of its own ledger row', async () => {
    // Older than any other test's floor, because this floor advance commits.
    const receivedAt = new Date(Date.now() - 500 * 86_400_000)
    const id = getMinUuidv7ForDate(receivedAt)
    const actorUri = 'https://retention-test.invalid/actor'
    const remoteActor = { ...(await createRemoteActorFixture()), actor_uri: actorUri }
    await withCommittedPostgresTransactionForTest(query =>
      insertFederationInboxReplayForTest(query, { id, receivedAt }),
    )
    const replay = async () => {
      await using query = await beginTransaction()
      await recordAndDispatchInboundActivityInTransaction(query, remoteActor, {
        id: `https://retention-test.invalid/activity/${id}`,
        type: 'Announce',
        actor: actorUri,
        object: 'https://voucha.test/ap/posts/some-post',
        signedAt: new Date(receivedAt.getTime() + 3_600_000),
      })
    }

    await using cleanup = await beginTransaction()
    expect(
      await cleanupActivityPubReplayLedgerForTest({
        batchSize: 1,
        maxBatches: 1,
        borrowedQuery: cleanup,
        scope: { activityIds: [id] },
      }),
    ).toMatchObject({ deleted: 1 })
    const settled = Promise.allSettled([replay()])
    await waitForContendingWrite(cleanup, 'recordInboxActivity', settled)
    await cleanup.commit()

    expect(await settled).toMatchObject([
      {
        status: 'rejected',
        reason: { status: 401, message: 'Activity signature date is retired' },
      },
    ])
  })
})

// Round-9 review fix: the sequential test in record-and-dispatch.test.mts (round-7) passes whether
// or not recoverDuplicateFollow's write is actually guarded — a separate read-then-check happens
// to agree with the write once the delete has already committed, either way. This is a direct
// unit test on upsertEntityRelation's skipIfDeleted option itself, the only way to distinguish the
// fixed atomic-conditional write from the unguarded ON CONFLICT it replaces.
describe('upsertEntityRelation skipIfDeleted guard', () => {
  it('does not resurrect an already-deleted relation', async () => {
    const remoteActor = await createRemoteActorFixture()
    const user = await createFederatedUser()
    const relationMetadata = getEntityRelationMetadataOrThrow({
      subjectType: 'remote_actor',
      objectType: 'user',
      predicate: 'follow',
    })

    await upsertEntityRelation(null, relationMetadata, { id: remoteActor.id }, [{ id: user.id }], {
      origin: 'remote',
    })
    await softDeleteEntityRelation(
      null,
      relationMetadata,
      { id: remoteActor.id },
      [{ id: user.id }],
      { origin: 'remote' },
    )

    const relations = await upsertEntityRelation(
      null,
      relationMetadata,
      { id: remoteActor.id },
      [{ id: user.id }],
      { origin: 'remote', skipIfDeleted: true },
    )
    expect(relations).toEqual([])

    const relation = await getEntityRelation(relationMetadata.table_name, remoteActor.id, user.id)
    expect(relation).toHaveLength(1)
    expect(relation[0]).toMatchObject({ deleted_at: expect.any(Date) })
  })

  it('still inserts a relation that was never created', async () => {
    const remoteActor = await createRemoteActorFixture()
    const user = await createFederatedUser()
    const relationMetadata = getEntityRelationMetadataOrThrow({
      subjectType: 'remote_actor',
      objectType: 'user',
      predicate: 'follow',
    })

    const relations = await upsertEntityRelation(
      null,
      relationMetadata,
      { id: remoteActor.id },
      [{ id: user.id }],
      { origin: 'remote', skipIfDeleted: true },
    )
    expect(relations).toHaveLength(1)
  })
})

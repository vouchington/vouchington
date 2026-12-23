import { describe, it, expect, beforeAll } from 'vitest'
import { upsertEntityRelation } from './upsert.mts'
import { softDeleteEntityRelation } from './delete.mts'
import { entityRelationMetadatum, type EntityRelationMetadata } from './metadata.mts'
import { beginTransaction, createTestPost, createTestUser } from '@voucha/test-helpers'
import type { PrivateUser } from '@voucha/types/entities/user'
import type { TransactionQuery } from '@data-stores/psql'

// ON CONFLICT DO UPDATE returns a row for a no-op retry just like it does for a fresh insert or a
// resurrection, so upsert.mts gates follow side effects on relations[].newly_active
// (build-insert-query.mts's RETURNING flag) instead of on relations.length > 0.
describe('upsertEntityRelation follow-upsert retry idempotency', () => {
  let userFollowUserMetadata: EntityRelationMetadata

  beforeAll(() => {
    userFollowUserMetadata = entityRelationMetadatum.find(
      m => m.subject_type === 'user' && m.object_type === 'user' && m.predicate === 'follow',
    )!
  })

  it('reports a re-follow after an unfollow as newly active', async () => {
    const follower: PrivateUser = await createTestUser()
    const followee = await createTestUser()

    await upsertEntityRelation(follower, userFollowUserMetadata, follower, [followee])
    await softDeleteEntityRelation(follower, userFollowUserMetadata, follower, [followee])

    expect(
      await upsertEntityRelation(follower, userFollowUserMetadata, follower, [followee]),
    ).toEqual([expect.objectContaining({ object_id: followee.id, newly_active: true })])
  })

  it('deduplicates repeated relation keys before writing one active follow', async () => {
    const follower: PrivateUser = await createTestUser()
    const followee = await createTestUser()

    const relations = await upsertEntityRelation(follower, userFollowUserMetadata, follower, [
      followee,
      followee,
    ])
    expect(relations).toHaveLength(1)
    expect(relations[0]).toMatchObject({
      subject_id: follower.id,
      object_id: followee.id,
      newly_active: true,
    })
    const retry = await upsertEntityRelation(follower, userFollowUserMetadata, follower, [
      followee,
      followee,
    ])
    expect(retry).toHaveLength(1)
    expect(retry[0]).toMatchObject({
      subject_id: follower.id,
      object_id: followee.id,
      newly_active: false,
    })
  })

  it('serializes reverse overlapping bidirectional writes while preserving caller object order', async () => {
    const creator = await createTestUser()
    const first = await createTestPost({ user: creator })
    const second = await createTestPost({ user: creator })
    const third = await createTestPost({ user: creator })
    const related = entityRelationMetadatum.find(
      relation =>
        relation.subject_type === 'post' &&
        relation.object_type === 'post' &&
        relation.predicate === 'related',
    )!

    const firstDispatching = Promise.withResolvers<void>()
    const secondDispatching = Promise.withResolvers<void>()
    const [forward, reverse] = await Promise.all([
      upsertBidirectionalWithBarrier(
        creator,
        related,
        first,
        [third, second],
        firstDispatching,
        secondDispatching,
      ),
      upsertBidirectionalWithBarrier(
        creator,
        related,
        second,
        [first],
        secondDispatching,
        firstDispatching,
      ),
    ])

    expect(forward.map(relation => relation.object_id)).toEqual([third.id, second.id])
    expect(reverse.map(relation => relation.object_id)).toEqual([first.id])
  })

  async function upsertBidirectionalWithBarrier(
    creator: PrivateUser,
    relation: EntityRelationMetadata,
    subject: { id: string },
    objects: Array<{ id: string }>,
    dispatching: PromiseWithResolvers<void>,
    peerDispatching: PromiseWithResolvers<void>,
  ) {
    await using transaction = await beginTransaction()
    const relations = await upsertEntityRelation(creator, relation, subject, objects, {
      query: createBarrieredQuery(transaction, dispatching, peerDispatching),
      vote: false,
    })
    await transaction.commit()
    return relations
  }

  function createBarrieredQuery(
    query: TransactionQuery,
    dispatching: PromiseWithResolvers<void>,
    peerDispatching: PromiseWithResolvers<void>,
  ): TransactionQuery {
    return Object.assign(
      async (input: string, values?: unknown[]) => {
        dispatching.resolve()
        await peerDispatching.promise
        // Both writers must send their original statements and bindings after the dispatch barrier.
        return query(input, values)
      },
      { client: query.client },
    ) as TransactionQuery
  }
})

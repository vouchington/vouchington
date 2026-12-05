import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { createTestCopyrightTrustedFlagger } from '@voucha/test-helpers/copyright-trusted-flaggers'
import { readPreservationHoldsForTest } from '@voucha/test-helpers/entities/user-legal-preservation-holds'
import {
  readRemainingHistoryIds,
  reserveHistoryRetentionFixtureIds,
} from '@voucha/test-helpers/history-retention-reads'
import {
  createHistoryRetentionWindow,
  insertTrustedFlaggerChangeAt,
} from '@voucha/test-helpers/history-retention-seeds'
import { afterPostgresTransactionQueryForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { runRetentionWithPendingHoldForTest } from '@voucha/test-helpers/preservation-hold-retention-race'
import { cleanupHistories } from '../cleanup-histories.mts'

const day = 24 * 60 * 60 * 1_000
const kind = 'copyright_trusted_flagger_changes' as const

async function seedChain(
  flaggerId: string,
  changedById: string,
  base: Date,
  offset: number,
  length = 3,
) {
  const ids: string[] = []
  let previousId: string | null = null
  for (const [index, changeType] of (['suspended', 'reinstated', 'suspended'] as const)
    .slice(0, length)
    .entries()) {
    previousId = await insertTrustedFlaggerChangeAt(
      flaggerId,
      changedById,
      previousId,
      changeType,
      new Date(base.getTime() + index * day + offset),
    )
    ids.push(previousId)
  }
  return ids
}

describe('copyright trusted flagger history retention hold race', () => {
  it('keeps a chain whose flagger user hold commits before the delete', async () => {
    const ownedIds = await reserveHistoryRetentionFixtureIds(kind)
    const { base, ...range } = createHistoryRetentionWindow(10 * day)
    const [admin, heldUser, unheldUser] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser(),
      createTestUser(),
    ])
    const [heldFlagger, unheldFlagger] = await Promise.all([
      createTestCopyrightTrustedFlagger(admin, heldUser.id),
      createTestCopyrightTrustedFlagger(admin, unheldUser.id),
    ])
    const heldIds = await seedChain(heldFlagger.id, admin.id, base, 0)
    const unheldIds = await seedChain(unheldFlagger.id, admin.id, base, 20)
    ownedIds.push(...heldIds, ...unheldIds)

    const hold = await runRetentionWithPendingHoldForTest(
      admin,
      heldUser.id,
      'deleteOldTrustedFlaggerHistoryPage',
      heldIds[0]!,
      () =>
        cleanupHistories({
          kinds: [kind],
          ...range,
          batchSize: 20,
          maxBatches: 2,
          now: new Date(base.getTime() + 1_100 * day),
        }),
    )

    expect(await readPreservationHoldsForTest(heldUser.id)).toEqual([
      expect.objectContaining({ id: hold.id, released_at: null }),
    ])
    expect(await readRemainingHistoryIds(kind, heldIds)).toEqual(heldIds)
    expect(await readRemainingHistoryIds(kind, unheldIds)).toEqual([unheldIds[2]])
  })

  it('keeps a chain whose existing change actor hold commits before the delete', async () => {
    const ownedIds = await reserveHistoryRetentionFixtureIds(kind)
    const { base, ...range } = createHistoryRetentionWindow(10 * day)
    const [admin, heldActor, flaggerUser, controlUser] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser({ administrator: true }),
      createTestUser(),
      createTestUser(),
    ])
    const [actorFlagger, controlFlagger] = await Promise.all([
      createTestCopyrightTrustedFlagger(admin, flaggerUser.id),
      createTestCopyrightTrustedFlagger(admin, controlUser.id),
    ])
    // The last change is the held actor's and lies past the purge page's upper bound.
    const seed = async (flaggerId: string, lastActorId: string, offset: number) => {
      const ids = await seedChain(flaggerId, admin.id, base, offset, 2)
      const last = await insertTrustedFlaggerChangeAt(
        flaggerId,
        lastActorId,
        ids[1]!,
        'suspended',
        new Date(base.getTime() + 11 * day + offset),
      )
      return [...ids, last]
    }
    const actorIds = await seed(actorFlagger.id, heldActor.id, 0)
    const controlIds = await seed(controlFlagger.id, admin.id, 20)
    ownedIds.push(...actorIds, ...controlIds)

    const hold = await runRetentionWithPendingHoldForTest(
      admin,
      heldActor.id,
      'deleteOldTrustedFlaggerHistoryPage',
      actorIds[0]!,
      () =>
        cleanupHistories({
          kinds: [kind],
          ...range,
          batchSize: 20,
          maxBatches: 2,
          now: new Date(base.getTime() + 1_110 * day),
        }),
    )

    expect(await readPreservationHoldsForTest(heldActor.id)).toEqual([
      expect.objectContaining({ id: hold.id, released_at: null }),
    ])
    expect(await readRemainingHistoryIds(kind, actorIds)).toEqual(actorIds)
    expect(await readRemainingHistoryIds(kind, controlIds)).toEqual([controlIds[2]])
  })

  it('defers a chain that gains an unlocked actor after the account read', async () => {
    const ownedIds = await reserveHistoryRetentionFixtureIds(kind)
    const { base, ...range } = createHistoryRetentionWindow(10 * day)
    const [admin, lateActor, flaggerUser, controlUser] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser({ administrator: true }),
      createTestUser(),
      createTestUser(),
    ])
    const [lateFlagger, controlFlagger] = await Promise.all([
      createTestCopyrightTrustedFlagger(admin, flaggerUser.id),
      createTestCopyrightTrustedFlagger(admin, controlUser.id),
    ])
    const lateIds = await seedChain(lateFlagger.id, admin.id, base, 0)
    const controlIds = await seedChain(controlFlagger.id, admin.id, base, 20)
    ownedIds.push(...lateIds, ...controlIds)

    let appendedId: string | undefined
    const restore = afterPostgresTransactionQueryForTest(
      '/* readTrustedFlaggerChainAccounts */',
      values => values.some(value => Array.isArray(value) && value.includes(lateIds[0])),
      async () => {
        appendedId = await insertTrustedFlaggerChangeAt(
          lateFlagger.id,
          lateActor.id,
          lateIds[2]!,
          'reinstated',
          new Date(base.getTime() + 3 * day),
        )
      },
    )
    try {
      await cleanupHistories({
        kinds: [kind],
        ...range,
        batchSize: 20,
        maxBatches: 2,
        now: new Date(base.getTime() + 1_100 * day),
      })
    } finally {
      restore()
    }
    if (!appendedId) throw new Error('The late change was not appended')
    ownedIds.push(appendedId)

    expect(await readRemainingHistoryIds(kind, lateIds)).toEqual(lateIds)
    expect(await readRemainingHistoryIds(kind, controlIds)).toEqual([controlIds[2]])
  })
})

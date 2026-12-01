import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { createTestCopyrightTrustedFlagger } from '@voucha/test-helpers/copyright-trusted-flaggers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  insertPreservationHoldForTest,
  releasePreservationHoldForTest,
} from '@voucha/test-helpers/entities/user-legal-preservation-holds'
import {
  attemptDirectTrustedFlaggerHistoryDelete,
  attemptDirectTrustedFlaggerHistoryUpdate,
  readRemainingHistoryIds,
  reserveHistoryRetentionFixtureIds,
} from '@voucha/test-helpers/history-retention-reads'
import {
  createHistoryRetentionWindow,
  insertTrustedFlaggerChangeAt,
} from '@voucha/test-helpers/history-retention-seeds'
import {
  getCopyrightTrustedFlagger,
  recordCopyrightTrustedFlaggerChange,
} from '@services/copyright-notices/trusted-flaggers'
import { cleanupHistories } from '../cleanup-histories.mts'
import { dataRetentionConfig } from '../config.mts'

const day = 24 * 60 * 60 * 1_000
const kind = 'copyright_trusted_flagger_changes' as const

async function seedChain(
  flaggerId: string,
  entries: readonly {
    changedById: string
    changeType: 'suspended' | 'reinstated' | 'revoked'
    at: Date
  }[],
): Promise<string[]> {
  const ids: string[] = []
  let previousId: string | null = null
  for (const entry of entries) {
    const id = await insertTrustedFlaggerChangeAt(
      flaggerId,
      entry.changedById,
      previousId,
      entry.changeType,
      entry.at,
    )
    ids.push(id)
    previousId = id
  }
  return ids
}

describe('copyright trusted flagger history retention', () => {
  it('removes superseded rows past the cutoff, keeps rows inside the window and the latest row, and preserves mutation guards', async () => {
    const ownedIds = await reserveHistoryRetentionFixtureIds(kind)
    const { base, ...range } = createHistoryRetentionWindow(1_300 * day)
    const [admin, linked] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser(),
    ])
    const flagger = await createTestCopyrightTrustedFlagger(admin, linked.id)
    const c1At = new Date(base.getTime() + 200 * day)
    const c2At = new Date(base.getTime() + 1_296 * day)
    const c3At = new Date(c2At.getTime() + day)
    const ids = await seedChain(flagger.id, [
      { changedById: admin.id, changeType: 'suspended', at: base },
      { changedById: admin.id, changeType: 'reinstated', at: c1At },
      { changedById: admin.id, changeType: 'suspended', at: c2At },
      { changedById: admin.id, changeType: 'reinstated', at: c3At },
    ])
    ownedIds.push(...ids)

    await expect(attemptDirectTrustedFlaggerHistoryDelete(ids[0]!)).rejects.toMatchObject({
      code: '23514',
    })
    await expect(attemptDirectTrustedFlaggerHistoryUpdate(ids[0]!)).rejects.toMatchObject({
      code: '23514',
    })

    const firstPass = await cleanupHistories({
      kinds: [kind],
      ...range,
      batchSize: 10,
      maxBatches: 2,
      now: new Date(c3At.getTime() + day),
    }).then(result => result[kind])
    expect(firstPass).toEqual({ scanned: 2, changed: 1, hasMore: false })
    expect(await readRemainingHistoryIds(kind, ids)).toEqual(ids.slice(1))

    const secondPass = await cleanupHistories({
      kinds: [kind],
      ...range,
      batchSize: 10,
      maxBatches: 2,
      now: new Date(c3At.getTime() + 1_095 * day + day),
    }).then(result => result[kind])
    expect(secondPass).toEqual({ scanned: 3, changed: 2, hasMore: false })
    expect(await readRemainingHistoryIds(kind, ids)).toEqual([ids[3]])
    expect((await getCopyrightTrustedFlagger(admin, flagger.id))?.status).toBe('active')

    const appended = await recordCopyrightTrustedFlaggerChange(admin, flagger.id, {
      changeType: 'suspended',
      reason: 'Suspended after retention pruned earlier history',
    })
    ownedIds.push(appended.id)
    expect((await getCopyrightTrustedFlagger(admin, flagger.id))?.status).toBe('suspended')
  })

  it('skips the whole chain when the flagger user or any change actor has an unreleased legal hold', async () => {
    const ownedIds = await reserveHistoryRetentionFixtureIds(kind)
    const { base, ...range } = createHistoryRetentionWindow(10 * day)
    const [unheldAdmin, heldAdmin, heldUser, unheldUser, actorHeldUser] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser({ administrator: true }),
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    const [heldFlagger, actorHeldFlagger, unheldFlagger] = await Promise.all([
      createTestCopyrightTrustedFlagger(unheldAdmin, heldUser.id),
      createTestCopyrightTrustedFlagger(unheldAdmin, actorHeldUser.id),
      createTestCopyrightTrustedFlagger(unheldAdmin, unheldUser.id),
    ])

    const [heldUserHoldId, heldActorHoldId] = await Promise.all([
      insertPreservationHoldForTest(heldUser.id, unheldAdmin.id),
      insertPreservationHoldForTest(heldAdmin.id, unheldAdmin.id),
    ])

    const heldIds = await seedChain(heldFlagger.id, [
      { changedById: unheldAdmin.id, changeType: 'suspended', at: base },
      { changedById: unheldAdmin.id, changeType: 'reinstated', at: new Date(base.getTime() + day) },
      {
        changedById: unheldAdmin.id,
        changeType: 'suspended',
        at: new Date(base.getTime() + 2 * day),
      },
    ])
    const actorHeldIds = await seedChain(actorHeldFlagger.id, [
      { changedById: unheldAdmin.id, changeType: 'suspended', at: new Date(base.getTime() + 10) },
      {
        changedById: unheldAdmin.id,
        changeType: 'reinstated',
        at: new Date(base.getTime() + day + 10),
      },
      {
        changedById: heldAdmin.id,
        changeType: 'suspended',
        at: new Date(base.getTime() + 2 * day + 10),
      },
    ])
    const unheldIds = await seedChain(unheldFlagger.id, [
      { changedById: unheldAdmin.id, changeType: 'suspended', at: new Date(base.getTime() + 20) },
      {
        changedById: unheldAdmin.id,
        changeType: 'reinstated',
        at: new Date(base.getTime() + day + 20),
      },
      {
        changedById: unheldAdmin.id,
        changeType: 'suspended',
        at: new Date(base.getTime() + 2 * day + 20),
      },
    ])
    ownedIds.push(...heldIds, ...actorHeldIds, ...unheldIds)

    const now = new Date(base.getTime() + 1_100 * day)
    await cleanupHistories({ kinds: [kind], ...range, batchSize: 20, maxBatches: 2, now })

    expect(await readRemainingHistoryIds(kind, heldIds)).toEqual(heldIds)
    expect(await readRemainingHistoryIds(kind, actorHeldIds)).toEqual(actorHeldIds)
    expect(await readRemainingHistoryIds(kind, unheldIds)).toEqual([unheldIds[2]])

    await Promise.all([
      releasePreservationHoldForTest(heldUserHoldId, unheldAdmin.id),
      releasePreservationHoldForTest(heldActorHoldId, unheldAdmin.id),
    ])
    await cleanupHistories({ kinds: [kind], ...range, batchSize: 20, maxBatches: 2, now })

    expect(await readRemainingHistoryIds(kind, heldIds)).toEqual([heldIds[2]])
    expect(await readRemainingHistoryIds(kind, actorHeldIds)).toEqual([actorHeldIds[2]])
  })

  it('clamps configured retention windows below 366 days to the 366-day floor', async () => {
    const ownedIds = await reserveHistoryRetentionFixtureIds(kind)
    const { base, ...range } = createHistoryRetentionWindow(200 * day)
    const [admin, linked] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser(),
    ])
    const flagger = await createTestCopyrightTrustedFlagger(admin, linked.id)
    const ids = await seedChain(flagger.id, [
      { changedById: admin.id, changeType: 'suspended', at: base },
      { changedById: admin.id, changeType: 'reinstated', at: new Date(base.getTime() + day) },
      { changedById: admin.id, changeType: 'suspended', at: new Date(base.getTime() + 100 * day) },
    ])
    ownedIds.push(...ids)

    const restore = overrideDynamicConfigFieldsForTest(dataRetentionConfig, {
      copyright_trusted_flagger_change_retention_days: 30,
    })
    try {
      await cleanupHistories({
        kinds: [kind],
        ...range,
        batchSize: 10,
        maxBatches: 2,
        now: new Date(base.getTime() + 365 * day),
      })
      expect(await readRemainingHistoryIds(kind, ids)).toEqual(ids)

      await cleanupHistories({
        kinds: [kind],
        ...range,
        batchSize: 10,
        maxBatches: 2,
        now: new Date(base.getTime() + 367 * day + 1),
      })
      expect(await readRemainingHistoryIds(kind, ids)).toEqual(ids.slice(1))
    } finally {
      restore()
    }
  })

  it('deletes a single chain cleanly when page boundaries split it across batches', async () => {
    const ownedIds = await reserveHistoryRetentionFixtureIds(kind)
    const { base, ...range } = createHistoryRetentionWindow(10 * day)
    const [admin, linked] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser(),
    ])
    const flagger = await createTestCopyrightTrustedFlagger(admin, linked.id)
    const ids = await seedChain(flagger.id, [
      { changedById: admin.id, changeType: 'suspended', at: base },
      { changedById: admin.id, changeType: 'reinstated', at: new Date(base.getTime() + day) },
      { changedById: admin.id, changeType: 'suspended', at: new Date(base.getTime() + 2 * day) },
      { changedById: admin.id, changeType: 'reinstated', at: new Date(base.getTime() + 3 * day) },
      { changedById: admin.id, changeType: 'revoked', at: new Date(base.getTime() + 4 * day) },
    ])
    ownedIds.push(...ids)

    const now = new Date(base.getTime() + 1_105 * day)
    const firstPage = await cleanupHistories({
      kinds: [kind],
      ...range,
      batchSize: 2,
      maxBatches: 1,
      now,
    }).then(result => result[kind])
    expect(firstPage).toEqual({ scanned: 2, changed: 2, hasMore: true })
    expect(await readRemainingHistoryIds(kind, ids)).toEqual(ids.slice(2))

    const remainder = await cleanupHistories({
      kinds: [kind],
      ...range,
      batchSize: 1,
      maxBatches: 5,
      now,
    }).then(result => result[kind])
    expect(remainder).toEqual({ scanned: 3, changed: 2, hasMore: false })
    expect(await readRemainingHistoryIds(kind, ids)).toEqual([ids[4]])
    expect((await getCopyrightTrustedFlagger(admin, flagger.id))?.status).toBe('revoked')
  })
})

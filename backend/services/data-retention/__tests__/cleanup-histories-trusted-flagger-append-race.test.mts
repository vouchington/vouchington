import { beginTransaction } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { describe, expect, it, onTestFinished } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { createTestCopyrightTrustedFlagger } from '@voucha/test-helpers/copyright-trusted-flaggers'
import {
  readPreservationHoldsForTest,
  releaseOpenPreservationHoldsForTest,
} from '@voucha/test-helpers/entities/user-legal-preservation-holds'
import {
  readRemainingHistoryIds,
  reserveHistoryRetentionFixtureIds,
} from '@voucha/test-helpers/history-retention-reads'
import {
  createHistoryRetentionWindow,
  insertTrustedFlaggerChangeAt,
} from '@voucha/test-helpers/history-retention-seeds'
import { withTestOwnedPostgresWait } from '@voucha/test-helpers/postgres-client-lock-observer'
import { getTestPostgresBackendProcessId } from '@voucha/test-helpers/postgres-lock-wait'
import { afterPostgresTransactionQueryForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { placeUserPreservationHold } from '../../users/preservation-holds.mts'
import { recordCopyrightTrustedFlaggerChange } from '../../copyright-notices/trusted-flaggers.mts'
import { cleanupHistories } from '../cleanup-histories.mts'

const day = 24 * 60 * 60 * 1_000
const kind = 'copyright_trusted_flagger_changes' as const

async function seedChain(flaggerId: string, changedById: string, base: Date) {
  const ids: string[] = []
  let previousId: string | null = null
  for (const [index, changeType] of (['suspended', 'reinstated', 'suspended'] as const).entries()) {
    previousId = await insertTrustedFlaggerChangeAt(
      flaggerId,
      changedById,
      previousId,
      changeType,
      new Date(base.getTime() + index * day),
    )
    ids.push(previousId)
  }
  return ids
}

/** An open transaction holding `mode` on the flagger row, as the append or the purge would. */
async function holdFlaggerRow(flaggerId: string, mode: 'FOR SHARE' | 'FOR NO KEY UPDATE') {
  const holder = await beginTransaction()
  const processId = await getTestPostgresBackendProcessId(holder)
  await holder(
    sql`/* testTrustedFlaggerAppendRace:holdFlagger */
      SELECT id FROM copyright_trusted_flaggers WHERE id = ${flaggerId}`.append(` ${mode}`),
  )
  return { holder, processId }
}

describe('copyright trusted flagger append vs history retention', () => {
  it('makes an append wait for a purge that holds the flagger row', async () => {
    const admin = await createTestUser({ administrator: true })
    const flaggerUser = await createTestUser()
    const flagger = await createTestCopyrightTrustedFlagger(admin, flaggerUser.id)
    const { holder, processId } = await holdFlaggerRow(flagger.id, 'FOR SHARE')

    const change = await withTestOwnedPostgresWait(
      {
        holderProcessId: processId,
        pool: 'write',
        lock: { kind: 'transaction' },
        queryMarker: 'recordCopyrightTrustedFlaggerChange:flagger',
        releaseHolder: () => holder[Symbol.asyncDispose](),
      },
      async waitForLock => {
        const append = recordCopyrightTrustedFlaggerChange(admin, flagger.id, {
          changeType: 'suspended',
          reason: 'Append behind a purge',
        })
        await waitForLock(append)
        await holder.commit()
        return append
      },
    )

    expect(change.copyright_trusted_flagger_id).toBe(flagger.id)
  })

  it('keeps the expired prefix when a new actor appends before the purge reads the actors', async () => {
    const ownedIds = await reserveHistoryRetentionFixtureIds(kind)
    const { base, ...range } = createHistoryRetentionWindow(10 * day)
    const [admin, newActor, flaggerUser] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser({ administrator: true }),
      createTestUser(),
    ])
    const flagger = await createTestCopyrightTrustedFlagger(admin, flaggerUser.id)
    const ids = await seedChain(flagger.id, admin.id, base)
    ownedIds.push(...ids)

    // An append by a new actor is in flight (flagger row held, change not yet committed).
    const { holder, processId } = await holdFlaggerRow(flagger.id, 'FOR NO KEY UPDATE')
    const { rows: appended } = await holder<{
      id: string
    }>(sql`/* testTrustedFlaggerAppendRace:append */
      INSERT INTO copyright_trusted_flagger_changes (
        copyright_trusted_flagger_id, previous_copyright_trusted_flagger_change_id,
        change_type, changed_by_id, reason
      ) VALUES (${flagger.id}, ${ids[2]!}, 'reinstated', ${newActor.id}, 'Append racing retention')
      RETURNING id`)
    ownedIds.push(appended[0]!.id)

    onTestFinished(() => releaseOpenPreservationHoldsForTest([newActor.id], admin.id))
    // The hold on the new actor commits after the purge read its actors, before the DELETE.
    let placedHold: Awaited<ReturnType<typeof placeUserPreservationHold>> | undefined
    const restore = afterPostgresTransactionQueryForTest(
      '/* readTrustedFlaggerChainAccounts */',
      values => values.some(value => Array.isArray(value) && value.includes(ids[0])),
      async () => {
        placedHold = await placeUserPreservationHold(admin, newActor.id, 'matter-append-race')
      },
    )
    try {
      await withTestOwnedPostgresWait(
        {
          holderProcessId: processId,
          pool: 'write',
          lock: { kind: 'transaction' },
          queryMarker: 'lockTrustedFlaggerRows',
          releaseHolder: () => holder[Symbol.asyncDispose](),
        },
        async waitForLock => {
          const retention = cleanupHistories({
            kinds: [kind],
            ...range,
            batchSize: 20,
            maxBatches: 2,
            now: new Date(base.getTime() + 1_100 * day),
          })
          await waitForLock(retention)
          await holder.commit()
          return retention
        },
      )
    } finally {
      restore()
    }
    const hold = placedHold
    if (!hold) throw new Error('The hold was not placed')

    expect(await readPreservationHoldsForTest(newActor.id)).toEqual([
      expect.objectContaining({ id: hold.id, released_at: null }),
    ])
    expect(await readRemainingHistoryIds(kind, ids)).toEqual(ids)
  })

  it('does not make a purge wait for an append on a different flagger', async () => {
    const ownedIds = await reserveHistoryRetentionFixtureIds(kind)
    const { base, ...range } = createHistoryRetentionWindow(10 * day)
    const [admin, flaggerUser, otherUser] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser(),
      createTestUser(),
    ])
    const [purged, appending] = await Promise.all([
      createTestCopyrightTrustedFlagger(admin, flaggerUser.id),
      createTestCopyrightTrustedFlagger(admin, otherUser.id),
    ])
    const ids = await seedChain(purged.id, admin.id, base)
    ownedIds.push(...ids)

    const { holder } = await holdFlaggerRow(appending.id, 'FOR NO KEY UPDATE')
    try {
      // The other flagger's row stays locked; a purge that waited on it would hang here.
      await cleanupHistories({
        kinds: [kind],
        ...range,
        batchSize: 20,
        maxBatches: 2,
        now: new Date(base.getTime() + 1_100 * day),
      })
    } finally {
      await holder[Symbol.asyncDispose]()
    }

    expect(await readRemainingHistoryIds(kind, ids)).toEqual([ids[2]])
  })
})

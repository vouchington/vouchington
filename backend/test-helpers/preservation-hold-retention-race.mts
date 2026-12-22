import { onTestFinished } from 'vitest'
import {
  placeCopyrightCasePreservationHold,
  releaseCopyrightCasePreservationHold,
} from '../services/copyright-notices/retention-review-closures.mts'
import { placeUserPreservationHold } from '../services/users/preservation-holds.mts'
import type { PrivateUser } from '../services/users/types.mts'
import { releaseOpenPreservationHoldsForTest } from './entities/user-legal-preservation-holds.mts'
import { afterPostgresTransactionQueryForTest } from './injected-postgres-transactions.mts'
import { withTestOwnedPostgresWait } from './postgres-client-lock-observer.mts'
import { getTestPostgresBackendProcessId } from './postgres-lock-wait.mts'

/** Pause production hold placement with its account locked, then commit the hold first. */
export async function runRetentionWithPendingHoldForTest(
  admin: PrivateUser,
  accountId: string,
  deleteMarker: string,
  retainedId: string,
  cleanup: () => Promise<unknown>,
  waitMarker = 'lockRetentionPreservationAccounts',
) {
  onTestFinished(() => releaseOpenPreservationHoldsForTest([accountId], admin.id))
  return runRetentionWithPendingPreservationForTest({
    holdMarker: '/* lockPreservationHoldUser:userExists */',
    subjectId: accountId,
    placeHold: () => placeUserPreservationHold(admin, accountId, 'matter-retention-race'),
    waitMarker,
    deleteMarker,
    retainedId,
    cleanup,
  })
}

/** Pause case hold placement after insert while the notice is locked. */
export async function runRetentionWithPendingCopyrightHoldForTest(
  admin: PrivateUser,
  noticeId: string,
  retainedId: string,
  cleanup: () => Promise<unknown>,
) {
  await runRetentionWithPendingPreservationForTest({
    holdMarker: '/* placeCopyrightCasePreservationHold */',
    subjectId: noticeId,
    placeHold: async () => {
      const hold = await placeCopyrightCasePreservationHold(admin, noticeId, 'court_request')
      onTestFinished(async () => {
        await releaseCopyrightCasePreservationHold(admin, noticeId, hold.id)
      })
      return hold
    },
    waitMarker: 'lockReviewDisputeCopyrightNotices',
    deleteMarker: 'deleteExpiredReviewDisputeChanges',
    retainedId,
    cleanup,
  })
}

async function runRetentionWithPendingPreservationForTest<T>(input: {
  holdMarker: string
  subjectId: string
  placeHold: () => Promise<T>
  waitMarker: string
  deleteMarker: string
  retainedId: string
  cleanup: () => Promise<unknown>
}): Promise<T> {
  const holderLocked = Promise.withResolvers<number>()
  const allowHoldCommit = Promise.withResolvers<void>()
  const restoreHold = afterPostgresTransactionQueryForTest(
    input.holdMarker,
    values => values.includes(input.subjectId),
    async query => {
      holderLocked.resolve(await getTestPostgresBackendProcessId(query))
      await allowHoldCommit.promise
    },
  )
  const hold = input.placeHold()
  try {
    const holderProcessId = await (async () => {
      try {
        return await Promise.race([
          holderLocked.promise,
          hold.then(() => {
            throw new Error('Hold placement finished before reaching the race hook')
          }),
        ])
      } finally {
        restoreHold()
      }
    })()
    let deletedBeforeHoldCommit = false
    let committingHold = false
    const restoreDelete = afterPostgresTransactionQueryForTest(
      input.deleteMarker,
      values => values.some(value => Array.isArray(value) && value.includes(input.retainedId)),
      async () => {
        deletedBeforeHoldCommit = !committingHold
        allowHoldCommit.resolve()
        await hold
      },
    )
    let retention: Promise<unknown> | undefined
    try {
      await withTestOwnedPostgresWait(
        {
          holderProcessId,
          pool: 'write',
          lock: { kind: 'transaction' },
          queryMarker: input.waitMarker,
          releaseHolder: async () => allowHoldCommit.resolve(),
        },
        async waitForLock => {
          retention = input.cleanup()
          await waitForLock(retention)
          committingHold = true
          allowHoldCommit.resolve()
          await retention
        },
      )
    } catch (err) {
      // On main there is no wait. Let the owned DELETE finish, then assert its committed outcome.
      if (
        !deletedBeforeHoldCommit ||
        !(err instanceof Error) ||
        err.message !== 'Owned action settled without its native lock wait'
      )
        throw err
      await retention
    } finally {
      restoreDelete()
    }
    return await hold
  } finally {
    allowHoldCommit.resolve()
    await hold.catch(() => {})
  }
}

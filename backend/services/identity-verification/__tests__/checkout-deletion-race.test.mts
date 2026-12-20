import { describe, expect, it } from 'vitest'
import { v7 } from 'uuid'
import { beginTransaction } from '@data-stores/psql'
import { lockUserDeletionRows } from '@services/users/delete-row-locks'
import { softDeleteAndScrubUserProfile } from '@services/users/delete-profile-pii'
import {
  createTestUser,
  getIdentityVerificationAttemptStates,
  getTestUserRaw,
  getUserVerificationState,
} from '@voucha/test-helpers'
import { afterPostgresTransactionQueryForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { waitForBlockedTestWriters } from '@voucha/test-helpers/postgres-lock-wait'
import { createPaymentPendingUser } from '@voucha/test-helpers/services/identity-verification/payment-pending-fixtures'
import { onCheckoutAbortedForIdentity } from '../event-session-terminal.mts'
import { startIdentityVerification } from '../start.mts'

const checkoutUrl = 'https://checkout.stripe.com/pay/cs_test'

async function deleteProfile(userId: string) {
  await using query = await beginTransaction()
  await lockUserDeletionRows(query, userId, userId)
  await softDeleteAndScrubUserProfile(userId, userId, query)
  await query.commit()
}

// Start the waiter before the holder commits, so its statement sees the pre-commit snapshot.
async function raceDeletion(
  userId: string,
  marker: string,
  deletionFirst: boolean,
  checkout: () => Promise<unknown>,
) {
  const deletionMarker = 'deleteUser:lockUserRow'
  const remove = () => deleteProfile(userId)
  let waiter: Promise<unknown> | undefined
  const restore = afterPostgresTransactionQueryForTest(
    deletionFirst ? deletionMarker : marker,
    values => values.includes(userId),
    async holder => {
      waiter = deletionFirst ? checkout() : remove()
      await Promise.race([
        waiter,
        waitForBlockedTestWriters(holder, deletionFirst ? marker : deletionMarker, 1),
      ])
    },
  )
  try {
    if (deletionFirst) await remove()
    else await checkout()
  } finally {
    restore()
    await waiter
  }

  if (!waiter) throw new Error('The competing transaction never started')
  expect((await getTestUserRaw(userId))?.deleted_at).toBeInstanceOf(Date)
  expect(await getUserVerificationState(userId)).toMatchObject({
    verification_status: 'unverified',
    verification_provider: null,
    pending_verification_session_id: null,
  })
}

async function raceStart(
  deletionFirst: boolean,
  check: (start: Promise<{ url: string }>) => Promise<void>,
) {
  const user = await createTestUser()
  const id = `cs_${v7()}`
  await raceDeletion(user.id, 'startIdentityVerification:claim-and-persist', deletionFirst, () =>
    check(
      startIdentityVerification(
        user,
        { successUrl: 'https://example.com/success', cancelUrl: 'https://example.com/cancel' },
        { createIdentityCheckoutSession: async () => ({ id, url: checkoutUrl }) },
      ),
    ),
  )
  return getIdentityVerificationAttemptStates(user.id)
}

async function raceAbort(deletionFirst: boolean) {
  const { user, checkoutSessionId } = await createPaymentPendingUser()
  await raceDeletion(user.id, 'onCheckoutAbortedForIdentity', deletionFirst, () =>
    onCheckoutAbortedForIdentity('evt_1', {
      id: checkoutSessionId,
      metadata: { intent: 'identity-verification', user_id: user.id },
    }),
  )
  return getIdentityVerificationAttemptStates(user.id)
}

describe('account deletion during identity checkout', () => {
  it('rejects the start and releases the unclaimed attempt when deletion wins', async () => {
    const attempts = await raceStart(true, async start => {
      await expect(start).rejects.toMatchObject({ status: 409 })
    })
    expect(attempts).toMatchObject([{ checkout_claimed_at: null, released_at: expect.any(Date) }])
  })

  it('scrubs the pending session after a winning start commits its claim', async () => {
    const attempts = await raceStart(false, async start => {
      await expect(start).resolves.toEqual({ url: checkoutUrl })
    })
    expect(attempts).toMatchObject([{ checkout_claimed_at: expect.any(Date), released_at: null }])
  })

  it('ignores an abort for the session cleared by deletion', async () => {
    expect(await raceAbort(true)).toMatchObject([{ released_at: null }])
  })

  it('preserves an attempt release when the abort commits before deletion', async () => {
    expect(await raceAbort(false)).toMatchObject([{ released_at: expect.any(Date) }])
  })
})

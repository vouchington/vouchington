import assert from 'node:assert/strict'
import type { TransactionQuery } from '@data-stores/psql'
import { seedUser } from '../run-support.mts'
import { seedUuidAtTimestamp } from './common.mts'

// One pending notice in `SUSPENDED_EVERY` comes from an actively suspended claimant, which the
// claimant-suspension filter rejects; the notices of claimants whose suspension was lifted stay
// eligible and are read through the same lookup.
const SUSPENDED_CLAIMANTS = 15
const LIFTED_CLAIMANTS = 5
const SUSPENDED_EVERY = 25
const SUSPENDED_OFFSET = 3
const LIFTED_OFFSET = 11

export function pendingEnforcementClaimants(timestamp: number, firstOffset: number) {
  const claimants = Array.from({ length: SUSPENDED_CLAIMANTS + LIFTED_CLAIMANTS }, (_, index) =>
    seedUuidAtTimestamp(timestamp, firstOffset + index),
  )
  return {
    claimants,
    suspended: claimants.slice(0, SUSPENDED_CLAIMANTS),
    lifted: claimants.slice(SUSPENDED_CLAIMANTS),
  }
}

/**
 * The pending backlog in the order the query walks it, and the claimant of every notice. Notice
 * `index` pairs with assessment `index`, so the backlog is notices `start` up to `end`. Backlog
 * notices from the suspended and lifted claimants are interleaved with the seeded user's.
 */
export function pendingEnforcementBacklog(
  notices: readonly string[],
  assessments: readonly string[],
  start: number,
  end: number,
  claimants: ReturnType<typeof pendingEnforcementClaimants>,
) {
  const backlog = assessments
    .slice(start, end)
    .map((id, position) => ({ id, suspended: position % SUSPENDED_EVERY === SUSPENDED_OFFSET }))
  const claimantByNotice = notices.map((_, index) => {
    const position = index - start
    if (position < 0 || position >= backlog.length) return seedUser.id
    const slot = Math.floor(position / SUSPENDED_EVERY)
    if (position % SUSPENDED_EVERY === SUSPENDED_OFFSET)
      return claimants.suspended[slot % SUSPENDED_CLAIMANTS]!
    if (position % SUSPENDED_EVERY === LIFTED_OFFSET)
      return claimants.lifted[slot % LIFTED_CLAIMANTS]!
    return seedUser.id
  })
  return { backlog, claimantByNotice }
}

export async function seedPendingEnforcementClaimants(
  query: TransactionQuery,
  claimants: ReturnType<typeof pendingEnforcementClaimants>,
) {
  const suspensions = await query(
    `/* seedCopyrightPendingEnforcementClaimants */
     WITH claimants AS (
       INSERT INTO users (id, username)
       SELECT id, 'explain-pending-claimant-' || id::text FROM unnest($1::uuid[]) AS input(id)
       RETURNING id
     )
     INSERT INTO user_suspensions (user_id, suspended_by_id, reason, lifted_at, lifted_by_id)
     SELECT claimants.id, $3::uuid, 'EXPLAIN pending enforcement fixture',
       CASE WHEN claimants.id = ANY($2::uuid[]) THEN CURRENT_TIMESTAMP END,
       CASE WHEN claimants.id = ANY($2::uuid[]) THEN $3::uuid END
     FROM claimants`,
    [claimants.claimants, claimants.lifted, seedUser.id],
  )
  assert.equal(suspensions.rowCount, claimants.claimants.length)
}

/** Deleting the claimants cascades to their suspensions; run it after the notices are gone. */
export async function cleanupPendingEnforcementClaimants(
  transaction: TransactionQuery,
  claimants: readonly string[],
) {
  await transaction(
    `/* cleanupCopyrightPendingEnforcementClaimants */
     DELETE FROM users WHERE id = ANY($1::uuid[])`,
    [claimants],
  )
  await transaction(
    `/* cleanupCopyrightPendingEnforcementClaimantIdentities */
     DELETE FROM retained_user_identities WHERE id = ANY($1::uuid[])`,
    [claimants],
  )
}

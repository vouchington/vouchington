import { isSerializationFailure } from '@modules/utils/serialization-conflict'
import { beginTransaction, type QueryExecutor } from '@data-stores/psql'
import { insertTestCommunityMember } from '../../entities/community-members.mts'
import { runBeforePostgresStatementForTest } from '../../injected-failures.mts'
import { waitForBlockedTestWriters } from '../../postgres-lock-wait.mts'

/** Hold the unique key until the claim has read eligibility and access loss has committed. */
export async function raceClassifierClaimWithAccessLoss<T>(
  communityId: string,
  userId: string,
  claim: () => Promise<T>,
  loseAccess: () => Promise<void>,
) {
  await using holder = await beginTransaction()
  await holder(
    `/* raceClassifierClaimWithAccessLoss */
    INSERT INTO community_classifier_slots (community_id, user_id, slot_number)
    VALUES ($1, $2, 1)`,
    [communityId, userId],
  )
  const pending = claim()
  try {
    await waitForBlockedTestWriters(holder, '/* claimCommunityClassifierSlot */', 1)
    await loseAccess()
  } finally {
    await holder.rollback()
  }
  return await pending
}

async function forceSequentialScans(query: QueryExecutor) {
  await query(`
    /* forceSequentialScans */
    SELECT set_config('enable_seqscan', 'on', true),
      set_config('enable_indexscan', 'off', true),
      set_config('enable_indexonlyscan', 'off', true),
      set_config('enable_bitmapscan', 'off', true)
  `)
}

export function overlapClassifierClaimWithUnrelatedMemberInsert(
  communityId: string,
  userId: string,
) {
  return runBeforePostgresStatementForTest('/* claimCommunityClassifierSlot */', async claim => {
    // Force relation-wide predicate reads to reproduce SSI escalation regardless of table size.
    await forceSequentialScans(claim)
    await claim('/* readMembersForClassifierClaimRace */ SELECT 1 FROM community_members LIMIT 1')
    await using writer = await beginTransaction({ serializable: true })
    await forceSequentialScans(writer)
    await writer(
      '/* readSlotsForClassifierClaimRace */ SELECT 1 FROM community_classifier_slots LIMIT 1',
    )
    await insertTestCommunityMember({ communityId, userId, query: writer })
    await writer.commit()
  })
}

export function classifierClaimConflict(error: unknown) {
  if (
    error instanceof Error &&
    'status' in error &&
    error.status === 409 &&
    isSerializationFailure(error.cause)
  )
    return 'conflict' as const
  throw error
}

import { beginTransaction } from '@data-stores/psql'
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

import type { PrivateUser } from '../../../services/users/types.mts'
import { deleteOwnAccount, deleteUserAsStaff } from '../../../services/users/delete.mts'
import { createTestReAuthenticationClaim } from '../../re-authentication.mts'
import {
  processUserDeletionBatch,
  type UserDeletionAttempt,
} from '../../../services/user-deletions/index.mts'
import { processUserDeletionPhaseBatch } from '../../../services/users/delete-phases.mts'

/** Deletes as the route would: with a fresh proof for yourself, as an administrator otherwise. */
export async function deleteUserForTest(currentUser: PrivateUser, user: PrivateUser) {
  if (currentUser.id !== user.id) return deleteUserAsStaff(currentUser, user)
  return deleteOwnAccount(await createTestReAuthenticationClaim(user.id))
}

export async function deleteUserAndDrainForTest(
  currentUser: PrivateUser,
  user: PrivateUser,
): Promise<void> {
  await drainUserDeletionForTest(await deleteUserForTest(currentUser, user))
}

export async function drainUserDeletionForTest(initialAttempt: UserDeletionAttempt): Promise<void> {
  let attempt: UserDeletionAttempt | null = initialAttempt
  for (let delivery = 0; attempt && delivery < 10_000; delivery++) {
    const current = attempt
    // Each successor token exists only after its batch commits.
    attempt = await processUserDeletionBatch(current.requestId, current.processingAttemptId, {
      processPhaseBatch: processUserDeletionPhaseBatch,
    })
  }
  if (attempt) throw new Error('User deletion test drain exceeded 10,000 deliveries')
}

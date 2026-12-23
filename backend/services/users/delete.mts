import { revokeAllAuthenticatedSessionsInTransaction } from '@services/jwt-session/user-session-revocation'
import { anonymizeEvalActor } from '@services/evals/deletion'
import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import assert from 'http-assert'
import {
  addUserDeletionExternalWorks,
  createUserDeletionRequest,
  type UserDeletionAttempt,
} from '@services/user-deletions'
import { DELETED_USER_ID } from './constants.mts'
import { currentUserCanDeleteUser } from './authorization.mts'
import {
  withAccountDeletionAuthentication,
  type ReAuthenticationClaim,
} from '@services/mfa/recent-authentication'
import {
  revokeVerifiedIdentitiesForDeletedUser,
  softDeleteAndScrubUserProfile,
} from './delete-profile-pii.mts'
import type { PrivateUser } from './types.mts'
import {
  finishUserDeletion,
  getUserDeletionCacheTags,
  type UserErasure,
} from './delete-follow-ups.mts'
import { assertCopyrightEvidenceAllowsDeletion } from './delete-copyright-evidence.mts'
import { lockUserDeletionRows, type UserDeletionTarget } from './delete-row-locks.mts'

async function establishUserDeletionRequest(
  query: TransactionQuery,
  target: UserDeletionTarget,
  requestedById: string,
) {
  const request = await createUserDeletionRequest(target.id, requestedById, {
    priorUsername: target.username,
    query,
  })
  return { request, target }
}

async function scrubUserDeletionIdentities(
  query: TransactionQuery,
  userId: string,
  requestedById: string,
): Promise<void> {
  const softDeleteRowCount = await softDeleteAndScrubUserProfile(userId, requestedById, query)
  assert(softDeleteRowCount > 0, 409, 'User is already deleted')
  await anonymizeEvalActor(query, userId)
  await revokeVerifiedIdentitiesForDeletedUser(userId, query)
}

async function addUserDeletionCacheEvictionWork(
  query: TransactionQuery,
  requestId: string,
  target: UserDeletionTarget,
): Promise<void> {
  await addUserDeletionExternalWorks(
    requestId,
    'cloudflare-cache-tag',
    getUserDeletionCacheTags(target),
    query,
  )
}

async function applyUserDeletionPrivacyFence(
  query: TransactionQuery,
  requestId: string,
  target: UserDeletionTarget,
  requestedById: string,
): Promise<void> {
  await scrubUserDeletionIdentities(query, target.id, requestedById)
  await addUserDeletionCacheEvictionWork(query, requestId, target)
}

/** Self-service deletion. Spends the claim's proof in the transaction that fences the account. */
export async function deleteOwnAccount(claim: ReAuthenticationClaim): Promise<UserDeletionAttempt> {
  assert(claim.userId !== DELETED_USER_ID, 403, 'Forbidden')
  const erasure = await withAccountDeletionAuthentication(
    claim,
    query => lockUserDeletionRows(query, claim.userId, claim.userId),
    ({ query, userId }, target) => fenceUserForDeletion(query, target, userId),
  )
  return finishUserDeletion(erasure)
}

/** An administrator deleting someone else's account. Deleting your own goes through the proof. */
export async function deleteUserAsStaff(
  currentUser: PrivateUser,
  user: PrivateUser,
): Promise<UserDeletionAttempt> {
  assert(currentUser.id !== user.id, 403, 'Forbidden')
  assert(currentUserCanDeleteUser(currentUser, user), 403, 'Forbidden')
  await using query = await beginTransaction()
  const target = await lockUserDeletionRows(query, user.id, currentUser.id)
  const erasure = await fenceUserForDeletion(query, target, currentUser.id)
  await query.commit()
  return await finishUserDeletion(erasure)
}

/** Writes the public privacy fence and the durable request in the caller's transaction. */
async function fenceUserForDeletion(
  query: TransactionQuery,
  locked: UserDeletionTarget,
  requestedById: string,
): Promise<UserErasure> {
  const userId = locked.id
  // ast-grep-ignore: no-three-sequential-awaits -- The request is recorded under the caller's account lock; the copyright guard must reject protected evidence before privacy-fence writes.
  const deletion = await establishUserDeletionRequest(query, locked, requestedById)
  await assertCopyrightEvidenceAllowsDeletion(query, userId)
  await applyUserDeletionPrivacyFence(query, deletion.request.id, deletion.target, requestedById)
  const sessions = await revokeAllAuthenticatedSessionsInTransaction(userId, query)
  return { userId, deletion, sessions }
}

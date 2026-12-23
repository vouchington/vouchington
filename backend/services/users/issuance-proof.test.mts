import { describe, expect, it } from 'vitest'
import { deleteOwnAccount, deleteUserAsStaff } from './delete.mts'
import type {
  AccountDeletionAuthentication,
  RecentAuthentication,
} from '@services/mfa/recent-authentication'

/** Never called: the type check fails if any of these calls starts to compile. */
function deleteWithoutRecentAuthentication(
  userId: string,
  access: RecentAuthentication,
  deletion: AccountDeletionAuthentication,
) {
  // @ts-expect-error a user id is not a re-authentication claim
  void deleteOwnAccount(userId)
  // @ts-expect-error the staff path takes both loaded users, not an id
  void deleteUserAsStaff(userId, userId)
  // @ts-expect-error an AccountDeletionAuthentication cannot be written by hand
  const forged: AccountDeletionAuthentication = { userId, close: () => {} }
  // @ts-expect-error a proof spent to grant access is not one for deleting the account
  const swapped: AccountDeletionAuthentication = access
  // @ts-expect-error a suspended member's deletion proof grants no access
  const widened: RecentAuthentication = deletion
  return [forged, swapped, widened]
}

describe('self-service account deletion', () => {
  it('has no signature that skips recent authentication', () => {
    expect(deleteWithoutRecentAuthentication).toBeTypeOf('function')
  })
})

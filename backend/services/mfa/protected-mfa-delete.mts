import type { AccountChangeSession } from './active-account-session.mts'
import type { TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import createHttpError from 'http-errors'
import { STAFF_MFA_REQUIRED } from '@modules/on-error/error-codes'
import { MFA_REQUIRED_ROLES } from '@modules/utils/mfa-required-roles'
import { getUserMfaStatus } from './status.mts'
import { withReauthenticatedAccountChange } from './account-change.mts'
import { conflictOnSerializationFailure } from '@modules/utils/serialization-conflict'
import { deletePasskey } from '@services/passkeys'
import { deleteTotpAuthenticator } from '@services/totp'
import { enqueueRecalculateUserVoteWeightBestEffort } from '@queues/vote-aggregation/enqueues/vote-weight'

async function assertStaffKeepsMfa(
  userId: string,
  query: TransactionQuery,
  pendingTotpId?: string,
): Promise<void> {
  if (pendingTotpId) {
    const { rows } =
      await query(sql`/* deletingVerifiedTotp */ SELECT 1 FROM user_totp_authenticators
      WHERE id = ${pendingTotpId} AND user_id = ${userId} AND verified_at IS NOT NULL LIMIT 1`)
    if (rows.length === 0) return
  }
  const status = await getUserMfaStatus(userId, { query })
  if (status.passkeysCount + status.totpCount > 1) return
  // ast-grep-ignore: backend-no-stored-role-read -- only keeps a staff account from removing its last factor
  const { rows } = await query(sql`/* staffMfaRequired */
    SELECT 1 FROM user_roles r JOIN user_role_types t ON t.id = r.role_type_id
    WHERE r.user_id = ${userId} AND t.slug = ANY(${MFA_REQUIRED_ROLES}::text[]) LIMIT 1
  `)
  if (rows.length > 0) {
    throw createHttpError(403, 'Administrators and moderators must keep an MFA method', {
      code: STAFF_MFA_REQUIRED,
    })
  }
}

export async function deletePasskeyWithMfaProtection(
  userId: string,
  passkeyId: string,
  reAuthToken: string | undefined,
  session: AccountChangeSession,
): Promise<void> {
  await conflictOnSerializationFailure(() =>
    withReauthenticatedAccountChange(
      userId,
      session,
      reAuthToken,
      async query => {
        await assertStaffKeepsMfa(userId, query)
        await deletePasskey(userId, passkeyId, query)
      },
      { serializable: true },
    ),
  )
  // Enqueue after the transaction commits so the job sees the committed delete.
  await enqueueRecalculateUserVoteWeightBestEffort(userId)
}

export async function deleteTotpAuthenticatorWithMfaProtection(
  userId: string,
  authenticatorId: string,
  reAuthToken: string | undefined,
  session: AccountChangeSession,
): Promise<void> {
  await conflictOnSerializationFailure(() =>
    withReauthenticatedAccountChange(
      userId,
      session,
      reAuthToken,
      async query => {
        await assertStaffKeepsMfa(userId, query, authenticatorId)
        await deleteTotpAuthenticator(userId, authenticatorId, query)
      },
      { serializable: true },
    ),
  )
}

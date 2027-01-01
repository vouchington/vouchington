import { runWithTransaction, type TransactionQuery } from '@data-stores/psql'
import { TOTP_AUTHENTICATOR_LIMIT_REACHED } from '@modules/on-error/error-codes'
import { decryptSecret } from '@modules/token-secrets'
import { getUserTotpAuthenticatorsMax } from '@services/user-product-limits'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import createHttpError from 'http-errors'
import type { PublicTotpAuthenticator } from './types.mts'
import { getTotpSecretPurpose } from '@modules/token-secrets/totp'
import { matchTotpTimeStep } from './codes.mts'

export async function verifyTotpSetup(
  userId: string,
  authenticatorId: string,
  code: string,
  options: { now?: number; query?: TransactionQuery } = {},
): Promise<PublicTotpAuthenticator> {
  const maxAuthenticators = getUserTotpAuthenticatorsMax()
  return runWithTransaction(options.query, async query => {
    // lock-reason: prevents: enabling a factor after credential erasure starts; writer: account deletion.
    await query(sql`/* verifyTotpSetup */ SELECT fn_lock_active_user_for_mutation(${userId})`)
    const { rows } = await query<{
      id: string
      name: string
      secret_ciphertext: string
      verified_at: Date | null
      created_at: Date
      verified_count: number
    }>(sql`/* verifyTotpSetup */
    SELECT id, name, secret_ciphertext, verified_at, created_at,
      (
        SELECT COUNT(*)::int FROM (
          SELECT id FROM user_totp_authenticators
          WHERE user_id = ${userId} AND verified_at IS NOT NULL
          LIMIT ${maxAuthenticators}
        ) verified_authenticators
      ) AS verified_count
    FROM user_totp_authenticators
    WHERE id = ${authenticatorId} AND user_id = ${userId}
    LIMIT 1
  `)
    assert(rows.length > 0, 404, 'Authenticator not found')

    const row = rows[0]
    assert(row.verified_at == null, 422, 'Authenticator already verified')
    // Several setups can start below the cap, so the cap has to hold here too.
    if (row.verified_count >= maxAuthenticators)
      throw createHttpError(400, 'Authenticator limit reached', {
        code: TOTP_AUTHENTICATOR_LIMIT_REACHED,
      })

    const secret = decryptSecret(row.secret_ciphertext, getTotpSecretPurpose(userId))
    const timeStep = matchTotpTimeStep(secret, code, options.now ?? Date.now())
    assert(timeStep !== null, 401, 'Invalid verification code')

    const result = await query<PublicTotpAuthenticator>(sql`/* verifyTotpSetup */
      UPDATE user_totp_authenticators
      SET verified_at = NOW(), last_used_time_step = ${timeStep}
      WHERE id = ${authenticatorId} AND user_id = ${userId} AND verified_at IS NULL
      RETURNING id, name, created_at
    `)
    const updatedRows = result.rows
    // Guard against concurrent verify requests (both can pass the pre-check above)
    assert(updatedRows.length > 0, 422, 'Authenticator already verified')

    return updatedRows[0]
  })
}

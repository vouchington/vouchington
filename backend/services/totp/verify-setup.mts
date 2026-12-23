import * as OTPAuth from 'otpauth'
import { runWithTransaction, type TransactionQuery } from '@data-stores/psql'
import { decryptSecret } from '@modules/token-secrets'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import type { PublicTotpAuthenticator } from './types.mts'
import { getTotpSecretPurpose } from './create.mts'

export async function verifyTotpSetup(
  userId: string,
  authenticatorId: string,
  code: string,
  options: { now?: number; query?: TransactionQuery } = {},
): Promise<PublicTotpAuthenticator> {
  return runWithTransaction(options.query, async query => {
    // lock-reason: prevents: enabling a factor after credential erasure starts; writer: account deletion.
    await query(sql`/* verifyTotpSetup */ SELECT fn_lock_active_user_for_mutation(${userId})`)
    const { rows } = await query<{
      id: string
      name: string
      secret_ciphertext: string
      verified_at: Date | null
      created_at: Date
    }>(sql`/* verifyTotpSetup */
    SELECT id, name, secret_ciphertext, verified_at, created_at
    FROM user_totp_authenticators
    WHERE id = ${authenticatorId} AND user_id = ${userId}
    LIMIT 1
  `)
    assert(rows.length > 0, 404, 'Authenticator not found')

    const row = rows[0]
    assert(row.verified_at == null, 422, 'Authenticator already verified')

    const totp = new OTPAuth.TOTP({
      issuer: 'Vouchington',
      label: row.name,
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
      secret: OTPAuth.Secret.fromBase32(
        decryptSecret(row.secret_ciphertext, getTotpSecretPurpose(userId)),
      ),
    })

    const now = options.now ?? Date.now()
    const delta = totp.validate({ token: code, window: 1, timestamp: now })
    assert(delta !== null, 401, 'Invalid verification code')
    const timeStep = Math.floor(now / (totp.period * 1000)) + delta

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

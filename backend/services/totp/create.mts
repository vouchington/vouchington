import { getTotpSecretPurpose } from '@modules/token-secrets/totp'
import * as OTPAuth from 'otpauth'
import { runWithTransaction, type TransactionQuery } from '@data-stores/psql'
import { TOTP_AUTHENTICATOR_LIMIT_REACHED } from '@modules/on-error/error-codes'
import { encryptSecret } from '@modules/token-secrets'
import { getUserTotpAuthenticatorsMax } from '@services/user-product-limits'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import createHttpError from 'http-errors'
import type { PublicTotpAuthenticator, TotpSetupData } from './types.mts'
import { createTotp } from './codes.mts'

export async function createTotpAuthenticator(
  userId: string,
  rawName: string,
  options: { query?: TransactionQuery } = {},
): Promise<TotpSetupData> {
  const name = rawName.trim()
  assert(name.length >= 1 && name.length <= 100, 422, 'Invalid name')

  const secret = new OTPAuth.Secret({ size: 20 })
  const totp = createTotp(secret, name)
  const maxAuthenticators = getUserTotpAuthenticatorsMax()

  return runWithTransaction(options.query, async query => {
    // lock-reason: prevents: storing a new authenticator after credential erasure starts; writer: account deletion.
    await query(
      sql`/* createTotpAuthenticator */ SELECT fn_lock_active_user_for_mutation(${userId})`,
    )
    const { rows } = await query<PublicTotpAuthenticator>(sql`/* createTotpAuthenticator */
      INSERT INTO user_totp_authenticators (user_id, secret_ciphertext, name)
      SELECT ${userId}, ${encryptSecret(secret.base32, getTotpSecretPurpose(userId))}, ${name}
      WHERE (
        SELECT COUNT(*) FROM (
          SELECT id FROM user_totp_authenticators
          WHERE user_id = ${userId} AND verified_at IS NOT NULL
          LIMIT ${maxAuthenticators}
        ) verified_authenticators
      ) < ${maxAuthenticators}
      RETURNING id, name, created_at
    `)
    const authenticator = rows[0]
    // Abandoned setups do not count: no screen lists them, so a user could not clear them.
    if (!authenticator)
      throw createHttpError(400, 'Authenticator limit reached', {
        code: TOTP_AUTHENTICATOR_LIMIT_REACHED,
      })

    return {
      authenticator,
      secret: secret.base32,
      uri: totp.toString(),
    }
  })
}

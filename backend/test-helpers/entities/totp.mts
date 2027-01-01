import { read, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import * as OTPAuth from 'otpauth'
import { v7 } from 'uuid'
import { encryptSecret } from '@modules/token-secrets'

export const TEST_TOTP_SECRET = 'JBSWY3DPEHPK3PXP' // well-known test secret // gitleaks:allow

export function generateTestTotpSecret(): string {
  return new OTPAuth.Secret({ size: 20 }).base32
}

// An explicit `id` lets tests engineer tie-key (equal-timestamp) fixtures: `created_at` on
// user_totp_authenticators is GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL, so it can
// only be controlled by crafting the UUIDv7 id itself (matching `msecs`, differing tail).
export async function insertTestTotpAuthenticator(
  userId: string,
  suffix: string,
  id?: string,
  secret: string = TEST_TOTP_SECRET,
) {
  const { rows } = await write(
    sql`/* insertTestTotpAuthenticator */
    INSERT INTO user_totp_authenticators (id, user_id, secret_ciphertext, name, verified_at)
    VALUES (
      ${id ?? v7()},
      ${userId},
      ${encryptSecret(secret, `totp-secret:${userId}`)},
      ${`Test Authenticator ${suffix}`},
      NOW()
    )
    RETURNING id, name, created_at
  `,
  )
  return rows[0] as { id: string; name: string; created_at: Date }
}

const SESSION_TOTP_SUFFIX = 'mfa-session-'
// More than the sign-ins that can be in progress at once for one user, and far below the hard
// maximum that `verifyTotpCode` reads.
const SESSION_TOTP_KEPT = 10

/**
 * Enroll a factor for one test sign-in. Shared seeded users sign in hundreds of times, so drop their
 * oldest sign-in factors: a real account cannot hold more than the authenticator maximum.
 */
export async function insertTestSessionTotpAuthenticator(userId: string, secret: string) {
  await write(sql`/* pruneTestSessionTotpAuthenticators */
    DELETE FROM user_totp_authenticators
    WHERE id IN (
      SELECT ranked.id
      FROM (
        SELECT id, ROW_NUMBER() OVER (ORDER BY id DESC) AS recency
        FROM user_totp_authenticators
        WHERE user_id = ${userId}
          AND starts_with(name, ${`Test Authenticator ${SESSION_TOTP_SUFFIX}`})
      ) AS ranked
      WHERE ranked.recency > ${SESSION_TOTP_KEPT}
    )
  `)
  return insertTestTotpAuthenticator(userId, `${SESSION_TOTP_SUFFIX}${v7()}`, undefined, secret)
}

export async function getTotpAuthenticatorVerifiedAt(id: string): Promise<Date | null> {
  const { rows } = await read(
    sql`/* getTotpAuthenticatorVerifiedAt */
    SELECT verified_at FROM user_totp_authenticators WHERE id = ${id}
  `,
  )
  return (rows[0]?.verified_at as Date | null) ?? null
}

export async function getTotpAuthenticatorSecretCiphertext(id: string): Promise<string | null> {
  const { rows } = await read(
    sql`/* getTotpAuthenticatorSecretCiphertext */
    SELECT secret_ciphertext FROM user_totp_authenticators WHERE id = ${id}
  `,
  )
  return (rows[0]?.secret_ciphertext as string | null) ?? null
}

export async function getTotpAuthenticatorName(id: string): Promise<string | null> {
  const { rows } = await read(
    sql`/* getTotpAuthenticatorName */
    SELECT name FROM user_totp_authenticators WHERE id = ${id}
  `,
  )
  return (rows[0]?.name as string | null) ?? null
}

export async function totpAuthenticatorExists(id: string): Promise<boolean> {
  const { rows } = await read(
    sql`/* totpAuthenticatorExists */
    SELECT 1 FROM user_totp_authenticators WHERE id = ${id}
  `,
  )
  return rows.length > 0
}

export function generateTestTotpCode(secret: string = TEST_TOTP_SECRET): string {
  const totp = new OTPAuth.TOTP({
    secret: OTPAuth.Secret.fromBase32(secret),
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
  })
  return totp.generate()
}

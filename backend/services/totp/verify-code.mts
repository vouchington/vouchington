import { write, type TransactionQuery, type QueryExecutor } from '@data-stores/psql'
import { decryptSecret } from '@modules/token-secrets'
import { USER_TOTP_AUTHENTICATORS_MAX } from '@services/user-product-limits'
import sql from 'sql-template-strings'
import { getTotpSecretPurpose } from '@modules/token-secrets/totp'
import { matchTotpTimeStep } from './codes.mts'

export async function verifyTotpCode(
  userId: string,
  code: string,
  options: { now?: number; query?: TransactionQuery } = {},
): Promise<{ authenticatorId: string } | null> {
  const now = options.now ?? Date.now()
  const query = options.query ?? write
  // The hard maximum, not the configured cap: lowering the cap must not refuse a stored factor.
  const { rows } = await query<{ id: string; secret_ciphertext: string }>(sql`/* verifyTotpCode */
    SELECT id, secret_ciphertext
    FROM user_totp_authenticators
    WHERE user_id = ${userId} AND verified_at IS NOT NULL
    LIMIT ${USER_TOTP_AUTHENTICATORS_MAX}
  `)

  const candidates: { id: string; timeStep: number }[] = []
  for (const row of rows) {
    const secret = decryptSecret(row.secret_ciphertext, getTotpSecretPurpose(userId))
    const timeStep = matchTotpTimeStep(secret, code, now)
    if (timeStep === null) continue
    candidates.push({ id: row.id, timeStep })
  }
  if (candidates.length === 0) return null
  return consumeTotpTimeSteps(userId, candidates, query)
}

async function consumeTotpTimeSteps(
  userId: string,
  candidates: { id: string; timeStep: number }[],
  query: QueryExecutor,
): Promise<{ authenticatorId: string } | null> {
  const { rows } = await query<{ id: string }>(sql`/* consumeTotpTimeSteps */
    UPDATE user_totp_authenticators AS authenticator
    SET last_used_time_step = candidate.time_step
    FROM unnest(${candidates.map(candidate => candidate.id)}::uuid[], ${candidates.map(candidate => candidate.timeStep)}::bigint[]) AS candidate(id, time_step)
    WHERE authenticator.id = candidate.id AND authenticator.user_id = ${userId}
      AND authenticator.verified_at IS NOT NULL
      AND (authenticator.last_used_time_step IS NULL OR authenticator.last_used_time_step < candidate.time_step)
    RETURNING authenticator.id
  `)
  return rows[0] ? { authenticatorId: rows[0].id } : null
}

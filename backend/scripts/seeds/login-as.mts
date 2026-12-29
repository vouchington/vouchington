import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { runWithTransaction } from '@data-stores/psql'
import { getUserMfaStatus } from '@services/mfa'
import { createTotpAuthenticator, verifyTotpSetup } from '@services/totp'
import { createTotp } from '@services/totp/codes'
import { Secret } from 'otpauth'
import sql from 'sql-template-strings'
import { directory, storeAuthenticator } from '../login-as/staff.mts'

export async function enrollStaff(userId: string, dir = directory): Promise<string | undefined> {
  return runWithTransaction(undefined, async query => {
    // lock-reason: prevents: duplicate enrollment by concurrent login-as commands; writer: login-as.
    await query(sql`/* enrollStaff */ SELECT fn_lock_active_user_for_mutation(${userId})`)
    const status = await getUserMfaStatus(userId, { query })
    if (status.hasMfa) {
      const { rows } = await query<{ id: string }>(sql`/* enrollStaff */
        SELECT id FROM user_totp_authenticators WHERE user_id = ${userId} AND verified_at IS NOT NULL
      `)
      return rows.find(row => existsSync(resolve(dir, row.id)))?.id
    }
    const { authenticator, secret } = await createTotpAuthenticator(userId, 'Local QA', { query })
    const totp = createTotp(Secret.fromBase32(secret))
    // Consume the previous step for setup so the current one is available for sign-in.
    const now = Date.now() - totp.period * 1000
    await verifyTotpSetup(userId, authenticator.id, totp.generate({ timestamp: now }), {
      query,
      now,
    })
    await storeAuthenticator(authenticator.id, secret, dir)
    return authenticator.id
  })
}

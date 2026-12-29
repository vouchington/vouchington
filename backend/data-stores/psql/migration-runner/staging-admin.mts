import { encryptSecret } from '@modules/token-secrets'
import { getTotpSecretPurpose, readQaAdminTotpSecret } from '@modules/token-secrets/totp'
import sql from 'sql-template-strings'
import type { QueryExecutor } from '../types.mts'

export async function seedStagingAdminTotp(writer: QueryExecutor): Promise<void> {
  if (process.env.ENVIRONMENT !== 'staging') return
  const secret = readQaAdminTotpSecret()
  if (!secret) return

  const { rows } = await writer<{ id: string }>(sql`/* seedStagingAdminTotp */
    SELECT u.id FROM users u JOIN user_email_addresses e ON e.user_id = u.id
    WHERE u.username = 'jong' AND u.platform_account_kind = 'official'
      AND e.email_address = 'jong@voucha.ai' AND e.is_primary
  `)
  const admin = rows[0]
  if (!admin) throw new Error('Missing official staging QA administrator')
  const ciphertext = encryptSecret(secret, getTotpSecretPurpose(admin.id))
  // Migrations run serially. Keep the replay counter even when rotating the seed.
  await writer(sql`/* seedStagingAdminTotp */
    MERGE INTO user_totp_authenticators AS factor
    USING (VALUES (${admin.id}::uuid, ${ciphertext}::text)) AS seed(user_id, ciphertext)
    ON factor.user_id = seed.user_id AND factor.name = 'Staging QA'
    WHEN MATCHED THEN UPDATE SET secret_ciphertext = seed.ciphertext,
      verified_at = COALESCE(factor.verified_at, CURRENT_TIMESTAMP)
    WHEN NOT MATCHED THEN INSERT (user_id, name, secret_ciphertext, verified_at)
      VALUES (seed.user_id, 'Staging QA', seed.ciphertext, CURRENT_TIMESTAMP)
  `)
}

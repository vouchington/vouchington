import { read, beginTransaction } from '@data-stores/psql'
import type { QueryExecutor, QueryOptions } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import type { ConsentType, UserConsent } from './types.mts'

export async function ensureConsentVersion(
  userId: string,
  consentType: ConsentType,
  version: string,
  options?: QueryOptions,
): Promise<void> {
  const activeVersion = await readActiveConsentVersion(options?.query ?? read, userId, consentType)
  if (activeVersion === version) return
  if (options?.query) return upgradeConsentVersion(options.query, userId, consentType, version)

  await using query = await beginTransaction()
  await upgradeConsentVersion(query, userId, consentType, version)
  await query.commit()
}

async function upgradeConsentVersion(
  query: QueryExecutor,
  userId: string,
  consentType: ConsentType,
  version: string,
): Promise<void> {
  // Resolve the active row through the unique index, even if a competing grant
  // replaced it while we waited. Preserve the previous version in the history.
  const { rows } = await query<{ revoked: boolean }>(sql`/* ensureConsentVersion */
    INSERT INTO user_consents (user_id, consent_type, version)
    VALUES (${userId}, ${consentType}, ${version})
    ON CONFLICT (user_id, consent_type) WHERE revoked_at IS NULL
    DO UPDATE SET revoked_at = GREATEST(clock_timestamp(), user_consents.created_at)
    WHERE user_consents.version <> EXCLUDED.version
    RETURNING revoked_at IS NOT NULL AS revoked
  `)
  if (!rows[0]?.revoked) return

  await query(sql`/* ensureConsentVersion */
    INSERT INTO user_consents (user_id, consent_type, version)
    VALUES (${userId}, ${consentType}, ${version})
  `)
}

async function readActiveConsentVersion(
  query: QueryExecutor,
  userId: string,
  consentType: ConsentType,
): Promise<string | undefined> {
  const { rows } = await query<{ version: string }>(sql`/* ensureConsentVersion */
    SELECT version FROM user_consents
    WHERE user_id = ${userId}
      AND consent_type = ${consentType}
      AND revoked_at IS NULL
    LIMIT 1
  `)
  return rows[0]?.version
}

export async function grantConsent(
  userId: string,
  consentType: ConsentType,
  version: string,
  options?: QueryOptions,
): Promise<UserConsent> {
  const run = async (query: QueryExecutor): Promise<UserConsent> => {
    await query(sql`/* grantConsent */
      UPDATE user_consents
      SET revoked_at = CURRENT_TIMESTAMP
      WHERE user_id = ${userId}
        AND consent_type = ${consentType}
        AND revoked_at IS NULL
    `)

    const { rows } = await query(sql`/* grantConsent */
      INSERT INTO user_consents (user_id, consent_type, version)
      VALUES (${userId}, ${consentType}, ${version})
      RETURNING id, user_id, consent_type, version, created_at, revoked_at
    `)

    return rows[0] as UserConsent
  }

  if (options?.query) return run(options.query)
  await using query = await beginTransaction()
  const result = await run(query)
  await query.commit()
  return result
}

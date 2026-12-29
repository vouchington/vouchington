import { beginTransaction, read, write, type QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'

export async function getTestPendingMicrosoftStoreVerification(options: {
  userId: string
  applicationId: string
}): Promise<string | null> {
  const { rows } = await read<{ id: string }>(sql`
    /* getTestPendingMicrosoftStoreVerification */ SELECT verification.id
    FROM membership_verifications verification
    JOIN membership_provider_contexts context ON context.id = verification.membership_provider_context_id
    WHERE verification.user_id = ${options.userId} AND context.provider = 'microsoft_store'
      AND context.environment = 'test' AND context.application_id = ${options.applicationId}
      AND verification.verified_at IS NULL AND verification.conflicted_at IS NULL AND verification.rejected_at IS NULL
    ORDER BY verification.id
    LIMIT 1`)
  return rows[0]?.id ?? null
}

export async function countTestPendingMicrosoftStoreVerifications(options: {
  userId: string
  applicationId: string
}): Promise<number> {
  const { rows } = await read<{ count: string }>(sql`
    /* countTestPendingMicrosoftStoreVerifications */ SELECT count(*)::TEXT AS count
    FROM membership_verifications verification
    JOIN membership_provider_contexts context ON context.id = verification.membership_provider_context_id
    WHERE verification.user_id = ${options.userId} AND context.provider = 'microsoft_store'
      AND context.environment = 'test' AND context.application_id = ${options.applicationId}
      AND verification.verified_at IS NULL AND verification.conflicted_at IS NULL AND verification.rejected_at IS NULL`)
  return Number(rows[0]?.count)
}

export async function countTestMicrosoftStoreVerifications(options: {
  userId: string
  applicationId: string
}): Promise<number> {
  const { rows } = await read<{ count: string }>(sql`
    /* countTestMicrosoftStoreVerifications */ SELECT count(*)::TEXT AS count
    FROM membership_verifications verification
    JOIN membership_provider_contexts context ON context.id = verification.membership_provider_context_id
    WHERE verification.user_id = ${options.userId} AND context.provider = 'microsoft_store'
      AND context.environment = 'test' AND context.application_id = ${options.applicationId}`)
  return Number(rows[0]?.count)
}

export async function listTestMicrosoftStoreSourceIds(options: {
  userId: string
  applicationId: string
}): Promise<string[]> {
  const { rows } = await read<{ id: string }>(sql`
    /* listTestMicrosoftStoreSourceIds */ SELECT source.id
    FROM membership_sources source
    INNER JOIN membership_provider_lineages lineage ON lineage.id = source.membership_provider_lineage_id
    INNER JOIN membership_provider_contexts context ON context.id = lineage.membership_provider_context_id
    WHERE source.user_id = ${options.userId} AND context.provider = 'microsoft_store'
      AND context.application_id = ${options.applicationId}
    ORDER BY source.id`)
  return rows.map(row => row.id)
}

export async function getTestMicrosoftStoreCredentials(options: {
  userId: string
  applicationId: string
}): Promise<{ collectionItemId: string; lastVerifiedEndAt: Date } | null> {
  const { rows } = await read<{ collectionItemId: string; lastVerifiedEndAt: Date }>(sql`
    /* getTestMicrosoftStoreCredentials */ SELECT collection_item_id AS "collectionItemId", last_verified_end_at AS "lastVerifiedEndAt"
    FROM membership_microsoft_store_credentials credential
    JOIN membership_provider_contexts context ON context.id = credential.membership_provider_context_id
    WHERE credential.user_id = ${options.userId} AND context.provider = 'microsoft_store'
      AND context.environment = 'test'
      AND context.application_id = ${options.applicationId}`)
  return rows[0] ?? null
}

export type TestMicrosoftStoreRecoveryCursor = {
  cursor: string | null
  upperBound: string | null
}

export async function getTestMicrosoftStoreRecoveryCursor(): Promise<TestMicrosoftStoreRecoveryCursor | null> {
  const { rows } = await read<{ cursor: string | null; upperBound: string | null }>(sql`
    /* getTestMicrosoftStoreRecoveryCursor */ SELECT cursor_source_id AS cursor,
      sweep_upper_bound_source_id AS "upperBound"
    FROM membership_microsoft_store_recovery_cursors
    WHERE is_singleton`)
  return rows[0] ?? null
}

export async function setTestMicrosoftStoreRecoveryCursor(
  position: TestMicrosoftStoreRecoveryCursor,
  query: QueryExecutor = write,
): Promise<void> {
  await query(sql`
    /* setTestMicrosoftStoreRecoveryCursor */ INSERT INTO membership_microsoft_store_recovery_cursors
      (is_singleton, cursor_source_id, sweep_upper_bound_source_id)
    VALUES (TRUE, ${position.cursor}::UUID, ${position.upperBound}::UUID)
    ON CONFLICT (is_singleton) DO UPDATE SET cursor_source_id = EXCLUDED.cursor_source_id,
      sweep_upper_bound_source_id = EXCLUDED.sweep_upper_bound_source_id`)
}

export async function setMicrosoftSourcePaidThrough(sourceId: string, end: Date | null) {
  await write(sql`/* setMicrosoftSourcePaidThrough */
    UPDATE membership_source_states
    SET effective_at = CURRENT_TIMESTAMP - INTERVAL '400 days',
        expires_at = ${end}::TIMESTAMPTZ,
        expired_at = CASE WHEN ${end}::TIMESTAMPTZ <= CURRENT_TIMESTAMP THEN ${end}::TIMESTAMPTZ END
    WHERE membership_source_id = ${sourceId}`)
}

// Adjacent ids keep unrelated purchases out of a test's frozen cursor range.
export async function addMicrosoftPurchases(
  sourceId: string,
  ids: string[],
  query: QueryExecutor = write,
) {
  await query(sql`/* addMicrosoftPurchases */
    WITH purchases AS (
      INSERT INTO membership_provider_lineages (id, membership_provider_context_id, provider_lineage_id)
      SELECT purchase.id, lineage.membership_provider_context_id, purchase.id::text
      FROM membership_sources source
      JOIN membership_provider_lineages lineage ON lineage.id = source.membership_provider_lineage_id
      CROSS JOIN unnest(${ids}::uuid[]) purchase(id)
      WHERE source.id = ${sourceId}
      RETURNING id
    ), sources AS (
      INSERT INTO membership_sources (id, user_id, source_kind, membership_provider_lineage_id)
      SELECT purchases.id, source.user_id, 'direct', purchases.id
      FROM purchases CROSS JOIN membership_sources source WHERE source.id = ${sourceId}
      RETURNING id
    )
    INSERT INTO membership_source_states (membership_source_id, source_kind,
      membership_provider_lineage_id, membership_product_id, effective_at)
    SELECT sources.id, 'direct', sources.id, state.membership_product_id, CURRENT_TIMESTAMP
    FROM sources CROSS JOIN membership_source_states state WHERE state.membership_source_id = ${sourceId}`)
}

// Roll back the singleton cursor so other suites never observe a partial test sweep.
export async function withMicrosoftRecoveryCursor(
  position: TestMicrosoftStoreRecoveryCursor,
  run: (query: QueryExecutor) => Promise<void>,
) {
  await using query = await beginTransaction()
  await setTestMicrosoftStoreRecoveryCursor(position, query)
  await run(query)
}

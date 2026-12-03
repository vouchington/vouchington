import { advisoryLockPool, write } from '@data-stores/psql'
import { checkoutPoolClient } from '@data-stores/psql/checkout-pool-client'
import sql from 'sql-template-strings'
import { randomUUID } from 'node:crypto'

/** Coordinates AI usage retention and partition DDL across test files on a shared database. */
export async function reserveTestAiUsageRetentionSweep(): Promise<() => Promise<void>> {
  const client = await checkoutPoolClient(advisoryLockPool)
  try {
    await client.query(`/* reserveTestAiUsageRetentionSweep */
      SELECT pg_advisory_lock(hashtextextended('test-ai-usage-retention-sweep', 0))`)
  } catch (err) {
    client.release(err instanceof Error ? err : new Error(String(err)))
    throw err
  }
  return async () => {
    try {
      const { rows } = await client.query<{ unlocked: boolean }>(`
        /* releaseTestAiUsageRetentionSweep */
        SELECT pg_advisory_unlock(hashtextextended('test-ai-usage-retention-sweep', 0)) AS unlocked
      `)
      if (!rows[0]?.unlocked) throw new Error('AI usage retention test lock was not held')
      client.release()
    } catch (err) {
      client.release(err instanceof Error ? err : new Error(String(err)))
      throw err
    }
  }
}

export async function readTestAiUsageRollups(
  communityId: string,
  monthStart: string,
): Promise<{
  communityCalls: string
  communityCost: string
  globalCalls: string
  globalCost: string
  globalUnpricedCalls: string
  communityCurrency: string | null
  globalCurrency: string | null
}> {
  const { rows } = await write<{
    community_calls: string
    community_cost: string
    global_calls: string
    global_cost: string
    global_unpriced_calls: string
    community_currency: string | null
    global_currency: string | null
  }>(sql`/* readTestAiUsageRollups */
    SELECT
      COALESCE((SELECT request_count FROM ai_usage_community_monthly_rollups
        WHERE community_id = ${communityId} AND month_start_on = ${monthStart}::date), 0)::text
        AS community_calls,
      COALESCE((SELECT cost_microunits FROM ai_usage_community_monthly_rollups
        WHERE community_id = ${communityId} AND month_start_on = ${monthStart}::date), 0)::text
        AS community_cost,
      COALESCE((SELECT request_count FROM ai_usage_global_monthly_rollups
        WHERE month_start_on = ${monthStart}::date), 0)::text AS global_calls,
      COALESCE((SELECT cost_microunits FROM ai_usage_global_monthly_rollups
        WHERE month_start_on = ${monthStart}::date), 0)::text AS global_cost,
      COALESCE((SELECT unpriced_request_count FROM ai_usage_global_monthly_rollups
        WHERE month_start_on = ${monthStart}::date), 0)::text AS global_unpriced_calls,
      (SELECT currency_code FROM ai_usage_community_monthly_rollups
        WHERE community_id = ${communityId} AND month_start_on = ${monthStart}::date)
        AS community_currency,
      (SELECT currency_code FROM ai_usage_global_monthly_rollups
        WHERE month_start_on = ${monthStart}::date) AS global_currency
  `)
  const row = rows[0]!
  return {
    communityCalls: row.community_calls,
    communityCost: row.community_cost,
    globalCalls: row.global_calls,
    globalCost: row.global_cost,
    globalUnpricedCalls: row.global_unpriced_calls,
    communityCurrency: row.community_currency,
    globalCurrency: row.global_currency,
  }
}

export async function countTestAiUsageRows(ids: readonly string[]): Promise<number> {
  const { rows } = await write<{ count: string }>(sql`/* countTestAiUsageRows */
    SELECT count(*)::text AS count FROM ai_usage_records WHERE id = ANY(${ids}::uuid[])
  `)
  return Number(rows[0]?.count ?? 0)
}

export async function readTestAiUsagePhysicalTableId(usageId: string): Promise<string | null> {
  const { rows } = await write<{ table_id: string }>(sql`/* readTestAiUsagePhysicalTableId */
    SELECT tableoid::text AS table_id FROM ai_usage_records WHERE id = ${usageId}
  `)
  return rows[0]?.table_id ?? null
}

export async function hasTestClassifierIdentity(id: string): Promise<boolean> {
  const { rows } = await write<{ present: boolean }>(sql`/* hasTestClassifierIdentity */
    SELECT EXISTS (SELECT 1 FROM classifier_run_identities WHERE id = ${id}) AS present
  `)
  return rows[0]?.present ?? false
}

export async function insertTestAiUsageResponseKey(id: string, usageId: string): Promise<string> {
  const responseId = `retention_${randomUUID()}`
  await write(sql`/* insertTestAiUsageResponseKey */
    INSERT INTO ai_usage_provider_response_keys (id, response_id, ai_usage_record_id)
    VALUES (${id}, ${responseId}, ${usageId})
  `)
  return responseId
}

export async function hasTestAiUsageResponseKey(responseId: string): Promise<boolean> {
  return (await readTestAiUsageResponseKey(responseId)) !== null
}

export async function readTestAiUsageResponseKey(
  responseId: string,
): Promise<{ id: string; ai_usage_record_id: string } | null> {
  const { rows } = await write<{ id: string; ai_usage_record_id: string }>(sql`
    /* readTestAiUsageResponseKey */
    SELECT id, ai_usage_record_id FROM ai_usage_provider_response_keys
    WHERE response_id = ${responseId}
  `)
  return rows[0] ?? null
}

export async function seedTestAiUsageCommunityRollup(
  communityId: string,
  monthStart: string,
  costMicrounits: string,
): Promise<void> {
  await write(sql`/* seedTestAiUsageCommunityRollup */
    INSERT INTO ai_usage_community_monthly_rollups (
      community_id, month_start_on, request_count, cost_microunits, currency_code
    ) VALUES (${communityId}, ${monthStart}::date, 1, ${costMicrounits}::bigint, 'usd')
  `)
}

import { getMinUuidv7ForDate } from '@modules/utils/ids'
import {
  assertSafeSqlIdentifier,
  expectedMonthlyPartitionBound,
  parseMonthlyPartitionName,
} from '@vouchington/postgres/partitions'
import type { QueryExecutor } from '../types.mts'
import type { OwnedTransaction } from '../setup.mts'

const SAVED_RESPONSE_KEYS = 'rebuild_ai_usage_response_keys'
const REPLAY_RETENTION_DAYS = 90

/** PostgreSQL terminates this session on deadline expiry, even between queries. */
export function observeAiUsageRetirementConnection(transaction: OwnedTransaction): void {
  const client = transaction.client
  let connectionError: Error | undefined
  const observeError = (error: Error) => {
    connectionError ??= error
  }
  const detach = () => {
    client.off('error', observeError)
    client.off('end', detach)
  }
  client.on('error', observeError)
  client.once('end', detach)

  const dispose = transaction[Symbol.asyncDispose]
  transaction[Symbol.asyncDispose] = async () => {
    try {
      await dispose.call(transaction)
    } catch (err) {
      // A failed rollback discards the client. Its socket can still emit errors until end.
      if (connectionError)
        throw new AggregateError([connectionError, err], 'AI usage retirement connection failed', {
          cause: err,
        })
      throw err
    }
    detach()
  }
}

function usageMonth(partition: string) {
  const parsed = parseMonthlyPartitionName(partition)!
  const start = new Date(Date.UTC(parsed.year, parsed.month - 1, 1))
  return {
    startOn: start.toISOString().slice(0, 10),
    lower: getMinUuidv7ForDate(start),
    upper: getMinUuidv7ForDate(new Date(Date.UTC(parsed.year, parsed.month, 1))),
  }
}

/** The key's age, independent of its backdated usage record, controls replay protection. */
export function aiUsageReplayKeysSql(partition: string, referenceDate: Date): string {
  const { lower, upper } = usageMonth(partition)
  const cutoff = getMinUuidv7ForDate(
    new Date(referenceDate.getTime() - REPLAY_RETENTION_DAYS * 86_400_000),
  )
  return `SELECT ai_usage_record_id AS key FROM ai_usage_provider_response_keys
    WHERE ai_usage_record_id >= '${lower}'::uuid AND ai_usage_record_id < '${upper}'::uuid
      AND id >= '${cutoff}'::uuid`
}

export async function getAiUsageReplayRefusal(
  query: QueryExecutor,
  partition: string,
  referenceDate: Date,
): Promise<'in-flight' | null> {
  const { rows } = await query(`/* getPartitionDropRefusal:aiUsageReplay */
    SELECT 1 WHERE EXISTS (${aiUsageReplayKeysSql(partition, referenceDate)} LIMIT 1)`)
  return rows.length > 0 ? 'in-flight' : null
}

/** Reject a renamed, detached, or otherwise misconfigured child before folding usage. */
export async function assertAiUsageRetirementBounds(
  query: QueryExecutor,
  partition: string,
): Promise<void> {
  const { year, month } = parseMonthlyPartitionName(partition)!
  const {
    rows: [child],
  } = await query<{ bound: string }>(
    `/* retireAiUsagePartition:attachedBounds */
     SELECT pg_get_expr(child.relpartbound, child.oid) AS bound
     FROM pg_inherits AS inheritance JOIN pg_class AS child ON child.oid = inheritance.inhrelid
     WHERE inheritance.inhparent = 'ai_usage_records'::regclass
       AND inheritance.inhrelid = to_regclass($1)
       AND NOT inheritance.inhdetachpending`,
    [partition],
  )
  if (child?.bound !== expectedMonthlyPartitionBound(year, month))
    throw new Error(`AI usage partition ${partition} does not match its expected monthly bounds`)
}

/** Fold only facts that will leave the parent, then clear the inbound FK before detach. */
export async function prepareAiUsagePartitionRetirement(
  query: QueryExecutor,
  partitionName: string,
  referenceDate: Date,
  protectedRowsTable?: string,
): Promise<void> {
  const partition = assertSafeSqlIdentifier(partitionName)
  const { startOn, lower, upper } = usageMonth(partition)
  const protectedRows = protectedRowsTable && assertSafeSqlIdentifier(protectedRowsTable)
  if (protectedRows) {
    await query(`/* retireAiUsagePartition:saveReplayKeys */
      CREATE TEMP TABLE ${SAVED_RESPONSE_KEYS} ON COMMIT DROP AS
      SELECT key.id, key.response_id, key.ai_usage_record_id FROM ${protectedRows} AS protected
      JOIN ai_usage_provider_response_keys AS key ON key.ai_usage_record_id = protected.id`)
  }

  // Both aggregate writes and the partition change commit together. A retained raw row is folded
  // only when its key expires and a later retirement actually removes it.
  await query(
    `/* retireAiUsagePartition:fold */
    WITH totals AS MATERIALIZED (
      SELECT record.community_id, GROUPING(record.community_id) = 1 AS is_global,
        count(*) AS request_count, sum(record.input_tokens) AS input_tokens,
        sum(record.output_tokens) AS output_tokens,
        count(*) FILTER (WHERE record.pricing_status = 'unpriced') AS unpriced_request_count,
        coalesce(sum(record.cost_microunits), 0)::bigint AS cost_microunits
      FROM ${partition} AS record
      WHERE NOT EXISTS (
        SELECT 1 FROM (${aiUsageReplayKeysSql(partition, referenceDate)}) AS protected
        WHERE protected.key = record.id
      )
      GROUP BY GROUPING SETS ((record.community_id), ())
      HAVING count(*) > 0
    ), community_rollups AS (
      INSERT INTO ai_usage_community_monthly_rollups (
        community_id, month_start_on, request_count, input_tokens, output_tokens,
        unpriced_request_count, cost_microunits, currency_code
      )
      SELECT community_id, $1::date, request_count, input_tokens, output_tokens,
        unpriced_request_count, cost_microunits, 'usd'::currency_codes
      FROM totals WHERE community_id IS NOT NULL AND NOT is_global
      ORDER BY community_id ASC NULLS LAST
      ON CONFLICT (community_id, month_start_on) DO UPDATE SET
        request_count = ai_usage_community_monthly_rollups.request_count + EXCLUDED.request_count,
        input_tokens = ai_usage_community_monthly_rollups.input_tokens + EXCLUDED.input_tokens,
        output_tokens = ai_usage_community_monthly_rollups.output_tokens + EXCLUDED.output_tokens,
        unpriced_request_count = ai_usage_community_monthly_rollups.unpriced_request_count + EXCLUDED.unpriced_request_count,
        cost_microunits = ai_usage_community_monthly_rollups.cost_microunits + EXCLUDED.cost_microunits
    )
    INSERT INTO ai_usage_global_monthly_rollups (
      month_start_on, request_count, input_tokens, output_tokens,
      unpriced_request_count, cost_microunits, currency_code
    )
    SELECT $1::date, request_count, input_tokens, output_tokens,
      unpriced_request_count, cost_microunits, 'usd'::currency_codes
    FROM totals WHERE is_global
    ON CONFLICT (month_start_on) DO UPDATE SET
      request_count = ai_usage_global_monthly_rollups.request_count + EXCLUDED.request_count,
      input_tokens = ai_usage_global_monthly_rollups.input_tokens + EXCLUDED.input_tokens,
      output_tokens = ai_usage_global_monthly_rollups.output_tokens + EXCLUDED.output_tokens,
      unpriced_request_count = ai_usage_global_monthly_rollups.unpriced_request_count + EXCLUDED.unpriced_request_count,
      cost_microunits = ai_usage_global_monthly_rollups.cost_microunits + EXCLUDED.cost_microunits
    RETURNING month_start_on`,
    [startOn],
  )

  await query(
    // no-mistakes-disable-next-line postgres-bounded-statements: clear only the retiring child's UUIDv7 range, with at most one key per usage row.
    `/* retireAiUsagePartition:clearReplayKeys */ DELETE FROM ai_usage_provider_response_keys
    WHERE ai_usage_record_id >= $1::uuid AND ai_usage_record_id < $2::uuid`,
    [lower, upper],
  )
}

/** Restore the same key IDs and pointers after their original usage IDs are reachable again. */
export async function restoreAiUsageReplayKeys(query: QueryExecutor): Promise<void> {
  await query(`/* retireAiUsagePartition:restoreReplayKeys */
    INSERT INTO ai_usage_provider_response_keys (id, response_id, ai_usage_record_id)
    SELECT id, response_id, ai_usage_record_id FROM ${SAVED_RESPONSE_KEYS}`)
}

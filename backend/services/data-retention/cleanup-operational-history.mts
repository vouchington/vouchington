import type { TransactionQuery } from '@data-stores/psql'
import { lockRetentionPreservationAccounts } from '@data-stores/psql/retention-preservation-lock'
import sql from 'sql-template-strings'
import { getMinUuidv7ForDate } from '@modules/utils'
import { getRetentionCutoffDate } from './cleanup-options.mts'
import type { OperationalHistoryKind } from './cleanup-operational-history-candidates.mts'

const AI_USAGE_REPLAY_RETENTION_DAYS = 90

export async function deleteExpiredOperationalHistory(
  query: TransactionQuery,
  kind: OperationalHistoryKind,
  ids: string[],
  cutoff: Date,
  now: Date,
): Promise<number> {
  const cutoffId = getMinUuidv7ForDate(cutoff)
  switch (kind) {
    case 'ai_usage_records':
      return foldExpiredAiUsage(query, ids, cutoffId, now)
    case 'mcp_call_audit_events': {
      await lockRetentionPreservationAccounts(
        query,
        sql`SELECT audit.actor_user_id FROM mcp_call_audit_events AS audit
          WHERE audit.id = ANY(${ids}::uuid[])`,
      )
      const { rowCount } = await query(
        `/* deleteExpiredMcpCallAuditEvents */
         DELETE FROM mcp_call_audit_events AS audit
         WHERE audit.id = ANY($1::uuid[]) AND audit.id < $2::uuid
           AND NOT EXISTS (
             SELECT 1 FROM user_legal_preservation_holds hold
             WHERE hold.account_user_id = audit.actor_user_id AND hold.released_at IS NULL
           )`,
        [ids, cutoffId],
      )
      return rowCount ?? 0
    }
    case 'reporting_source_day_events': {
      const { rowCount } = await query(
        `/* deleteExpiredReportingSourceDayEvents */
         DELETE FROM reporting_source_day_events
         WHERE id = ANY($1::uuid[]) AND id < $2::uuid`,
        [ids, cutoffId],
      )
      return rowCount ?? 0
    }
    case 'session_referral_attributions': {
      const { rowCount } = await query(
        `/* deleteExpiredSessionReferralAttributions */
         DELETE FROM session_referral_attributions
         WHERE id = ANY($1::uuid[]) AND id < $2::uuid`,
        [ids, cutoffId],
      )
      return rowCount ?? 0
    }
  }
}

/** The DELETE's returned rows determine both totals, including when two sweeps overlap. */
async function foldExpiredAiUsage(
  query: TransactionQuery,
  ids: string[],
  cutoffId: string,
  now: Date,
): Promise<number> {
  const replayCutoffId = getMinUuidv7ForDate(
    getRetentionCutoffDate(AI_USAGE_REPLAY_RETENTION_DAYS, now),
  )
  const { rows } = await query<{ deleted: number }>(
    `/* foldExpiredAiUsage */
     WITH deleted AS (
       DELETE FROM ai_usage_records AS record
       WHERE record.id = ANY($1::uuid[]) AND record.id < $2::uuid
         AND NOT EXISTS (
           SELECT 1 FROM ai_usage_provider_response_keys AS response_key
           WHERE response_key.ai_usage_record_id = record.id AND response_key.id >= $3::uuid
         )
       RETURNING record.agent_slug, record.community_id, record.input_tokens, record.output_tokens,
         record.pricing_status, record.cost_microunits,
         date_trunc('month', record.created_at AT TIME ZONE 'UTC')::date AS month_start_on
     ), totals AS MATERIALIZED (
       SELECT month_start_on, community_id, GROUPING(community_id) = 1 AS is_global,
         count(*) AS request_count, sum(input_tokens) AS input_tokens,
         sum(output_tokens) AS output_tokens,
         count(*) FILTER (WHERE pricing_status = 'unpriced') AS unpriced_request_count,
         coalesce(sum(cost_microunits), 0)::bigint AS cost_microunits
       FROM deleted
       WHERE agent_slug <> 'eval-byo'
       GROUP BY GROUPING SETS ((month_start_on, community_id), (month_start_on))
     ), community_rollups AS (
       INSERT INTO ai_usage_community_monthly_rollups (
         community_id, month_start_on, request_count, input_tokens, output_tokens,
         unpriced_request_count, cost_microunits, currency_code
       )
       SELECT community_id, month_start_on, request_count, input_tokens, output_tokens,
         unpriced_request_count, cost_microunits, 'usd'::currency_codes
       FROM totals WHERE community_id IS NOT NULL AND NOT is_global
       ORDER BY community_id, month_start_on
       ON CONFLICT (community_id, month_start_on) DO UPDATE SET
         request_count = ai_usage_community_monthly_rollups.request_count + EXCLUDED.request_count,
         input_tokens = ai_usage_community_monthly_rollups.input_tokens + EXCLUDED.input_tokens,
         output_tokens = ai_usage_community_monthly_rollups.output_tokens + EXCLUDED.output_tokens,
         unpriced_request_count = ai_usage_community_monthly_rollups.unpriced_request_count + EXCLUDED.unpriced_request_count,
         cost_microunits = ai_usage_community_monthly_rollups.cost_microunits + EXCLUDED.cost_microunits
     ), global_rollups AS (
       INSERT INTO ai_usage_global_monthly_rollups (
         month_start_on, request_count, input_tokens, output_tokens,
         unpriced_request_count, cost_microunits, currency_code
       )
       SELECT month_start_on, request_count, input_tokens, output_tokens,
         unpriced_request_count, cost_microunits, 'usd'::currency_codes
       FROM totals WHERE is_global
       ORDER BY month_start_on
       ON CONFLICT (month_start_on) DO UPDATE SET
         request_count = ai_usage_global_monthly_rollups.request_count + EXCLUDED.request_count,
         input_tokens = ai_usage_global_monthly_rollups.input_tokens + EXCLUDED.input_tokens,
         output_tokens = ai_usage_global_monthly_rollups.output_tokens + EXCLUDED.output_tokens,
         unpriced_request_count = ai_usage_global_monthly_rollups.unpriced_request_count + EXCLUDED.unpriced_request_count,
         cost_microunits = ai_usage_global_monthly_rollups.cost_microunits + EXCLUDED.cost_microunits
     )
     SELECT count(*)::int AS deleted FROM deleted`,
    [ids, cutoffId, replayCutoffId],
  )
  return rows[0]!.deleted
}

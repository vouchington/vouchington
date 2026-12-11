import type { TransactionQuery } from '@data-stores/psql'

export type OperationalHistoryKind =
  | 'ai_usage_records'
  | 'mcp_call_audit_events'
  | 'reporting_source_day_events'
  | 'session_referral_attributions'

export async function listRawOperationalHistoryCandidates(
  query: TransactionQuery,
  kind: OperationalHistoryKind,
  params: (string | number | null)[],
): Promise<{ id: string }[]> {
  switch (kind) {
    case 'ai_usage_records': {
      const { rows } = await query<{ id: string }>(
        `/* listRawAiUsageRecordsCandidates */
         SELECT id FROM ai_usage_records
         WHERE id >= COALESCE($3::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id > COALESCE($1::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id < $2::uuid
         ORDER BY id LIMIT $4`,
        params,
      )
      return rows
    }
    case 'mcp_call_audit_events': {
      const { rows } = await query<{ id: string }>(
        `/* listRawMcpCallAuditEventsCandidates */
         SELECT id FROM mcp_call_audit_events
         WHERE id >= COALESCE($3::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id > COALESCE($1::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id < $2::uuid
         ORDER BY id LIMIT $4`,
        params,
      )
      return rows
    }
    case 'reporting_source_day_events': {
      const { rows } = await query<{ id: string }>(
        `/* listRawReportingSourceDayEventsCandidates */
         SELECT id FROM reporting_source_day_events
         WHERE id >= COALESCE($3::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id > COALESCE($1::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id < $2::uuid
         ORDER BY id LIMIT $4`,
        params,
      )
      return rows
    }
    case 'session_referral_attributions': {
      const { rows } = await query<{ id: string }>(
        `/* listRawSessionReferralAttributionsCandidates */
         SELECT id FROM session_referral_attributions
         WHERE id >= COALESCE($3::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id > COALESCE($1::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id < $2::uuid
         ORDER BY id LIMIT $4`,
        params,
      )
      return rows
    }
  }
}

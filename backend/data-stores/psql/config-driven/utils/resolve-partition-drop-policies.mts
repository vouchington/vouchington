import {
  MCP_CALL_AUDIT,
  PARTITION_DROP_POLICIES,
  REVIEW_DISPUTE_HISTORY,
  mcpCallAuditDropPolicy,
  reviewDisputeHistoryDropPolicy,
  type PartitionDropPolicy,
} from './partition-drop-policies.mts'

export type MonthlyPartitionRetentionOverrides = {
  reviewDisputeRetentionMonths?: number
  mcpCallAuditRetentionDays?: number
}

export function resolvePartitionDropPolicies(
  overrides?: MonthlyPartitionRetentionOverrides,
): Record<string, PartitionDropPolicy> {
  return {
    ...PARTITION_DROP_POLICIES,
    [REVIEW_DISPUTE_HISTORY]: reviewDisputeHistoryDropPolicy(
      overrides?.reviewDisputeRetentionMonths,
    ),
    [MCP_CALL_AUDIT]: mcpCallAuditDropPolicy(overrides?.mcpCallAuditRetentionDays),
  }
}

export function resolvePartitionDropPolicy(
  table: string,
  overrides?: MonthlyPartitionRetentionOverrides,
): PartitionDropPolicy | undefined {
  if (table === REVIEW_DISPUTE_HISTORY)
    return reviewDisputeHistoryDropPolicy(overrides?.reviewDisputeRetentionMonths)
  if (table === MCP_CALL_AUDIT) return mcpCallAuditDropPolicy(overrides?.mcpCallAuditRetentionDays)
  return PARTITION_DROP_POLICIES[table]
}

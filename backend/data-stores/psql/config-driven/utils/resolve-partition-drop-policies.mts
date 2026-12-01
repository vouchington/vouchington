import {
  MCP_CALL_AUDIT,
  MCP_CALL_AUDIT_RETENTION,
  PARTITION_DROP_POLICIES,
  REVIEW_DISPUTE_HISTORY,
  REVIEW_DISPUTE_HISTORY_RETENTION,
  type PartitionDropPolicy,
} from './partition-drop-policies.mts'

export type MonthlyPartitionRetentionOverrides = {
  reviewDisputeRetentionMonths?: number
  mcpCallAuditRetentionDays?: number
}

function isWithinRetentionBounds(
  value: number | undefined,
  { minimum, maximum }: { minimum: number; maximum: number },
): value is number {
  return value !== undefined && Number.isSafeInteger(value) && value >= minimum && value <= maximum
}

export function reviewDisputeHistoryDropPolicy(months: number | undefined): PartitionDropPolicy {
  const policy = PARTITION_DROP_POLICIES[REVIEW_DISPUTE_HISTORY]!
  return isWithinRetentionBounds(months, REVIEW_DISPUTE_HISTORY_RETENTION)
    ? { ...policy, minimumRetentionMonths: months }
    : policy
}

export function mcpCallAuditDropPolicy(days: number | undefined): PartitionDropPolicy {
  const policy = PARTITION_DROP_POLICIES[MCP_CALL_AUDIT]!
  return isWithinRetentionBounds(days, MCP_CALL_AUDIT_RETENTION)
    ? { ...policy, minimumRetentionDays: days }
    : policy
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

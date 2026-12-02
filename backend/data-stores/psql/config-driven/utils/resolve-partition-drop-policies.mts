import {
  AI_USAGE_RAW_RETENTION,
  AI_USAGE_RECORDS,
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
  aiUsageRawRetentionDays?: number
}

function isWithinRetentionBounds(
  value: number | undefined,
  { minimum, maximum }: { minimum: number; maximum: number },
): value is number {
  return value !== undefined && Number.isSafeInteger(value) && value >= minimum && value <= maximum
}

function withRetentionOverride(
  table: string,
  field: 'minimumRetentionMonths' | 'minimumRetentionDays',
  value: number | undefined,
  bounds: { minimum: number; maximum: number },
): PartitionDropPolicy {
  return isWithinRetentionBounds(value, bounds)
    ? { ...PARTITION_DROP_POLICIES[table]!, [field]: value }
    : PARTITION_DROP_POLICIES[table]!
}

export function reviewDisputeHistoryDropPolicy(months: number | undefined): PartitionDropPolicy {
  return withRetentionOverride(
    REVIEW_DISPUTE_HISTORY,
    'minimumRetentionMonths',
    months,
    REVIEW_DISPUTE_HISTORY_RETENTION,
  )
}

export function mcpCallAuditDropPolicy(days: number | undefined): PartitionDropPolicy {
  return withRetentionOverride(
    MCP_CALL_AUDIT,
    'minimumRetentionDays',
    days,
    MCP_CALL_AUDIT_RETENTION,
  )
}

function aiUsageDropPolicy(days: number | undefined): PartitionDropPolicy {
  return withRetentionOverride(
    AI_USAGE_RECORDS,
    'minimumRetentionDays',
    days,
    AI_USAGE_RAW_RETENTION,
  )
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
    [AI_USAGE_RECORDS]: aiUsageDropPolicy(overrides?.aiUsageRawRetentionDays),
  }
}

export function resolvePartitionDropPolicy(
  table: string,
  overrides?: MonthlyPartitionRetentionOverrides,
): PartitionDropPolicy | undefined {
  if (table === REVIEW_DISPUTE_HISTORY)
    return reviewDisputeHistoryDropPolicy(overrides?.reviewDisputeRetentionMonths)
  if (table === MCP_CALL_AUDIT) return mcpCallAuditDropPolicy(overrides?.mcpCallAuditRetentionDays)
  if (table === AI_USAGE_RECORDS) return aiUsageDropPolicy(overrides?.aiUsageRawRetentionDays)
  return PARTITION_DROP_POLICIES[table]
}

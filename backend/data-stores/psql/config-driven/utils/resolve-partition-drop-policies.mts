import {
  AI_USAGE_RAW_RETENTION,
  AI_USAGE_RECORDS,
  MCP_CALL_AUDIT,
  MCP_CALL_AUDIT_RETENTION,
  PARTITION_DROP_POLICIES,
  type PartitionDropPolicy,
} from './partition-drop-policies.mts'

export type MonthlyPartitionRetentionOverrides = {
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
  return Object.fromEntries(
    Object.keys(PARTITION_DROP_POLICIES).map(table => [
      table,
      resolvePartitionDropPolicy(table, overrides)!,
    ]),
  )
}

export function resolvePartitionDropPolicy(
  table: string,
  overrides?: MonthlyPartitionRetentionOverrides,
): PartitionDropPolicy | undefined {
  if (table === MCP_CALL_AUDIT) return mcpCallAuditDropPolicy(overrides?.mcpCallAuditRetentionDays)
  if (table === AI_USAGE_RECORDS) return aiUsageDropPolicy(overrides?.aiUsageRawRetentionDays)
  return PARTITION_DROP_POLICIES[table]
}

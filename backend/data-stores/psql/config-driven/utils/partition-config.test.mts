import { describe, expect, it } from 'vitest'
import {
  ALL_MONTHLY_PARTITION_TABLES,
  CLASSIFIER_RESULT_PARTITION_TABLES,
  MCP_CALL_AUDIT_PARTITION_TABLES,
  POST_PARTITION_TABLES,
  USER_KEY_PARTITION_TABLES,
  USER_SESSION_PARTITION_TABLES,
  USER_DATA_REQUEST_PARTITION_TABLES,
} from './partition-config.mts'
import {
  MCP_CALL_AUDIT,
  MCP_CALL_AUDIT_RETENTION,
  PARTITION_DROP_POLICIES,
} from './partition-drop-policies.mts'
import {
  mcpCallAuditDropPolicy,
  resolvePartitionDropPolicies,
  resolvePartitionDropPolicy,
} from './resolve-partition-drop-policies.mts'

describe('partition drop policy coverage', () => {
  it('declares a fail-closed minimum for every configured partitioned table', () => {
    const tables = [
      ...POST_PARTITION_TABLES,
      ...CLASSIFIER_RESULT_PARTITION_TABLES,
      ...USER_SESSION_PARTITION_TABLES,
      ...USER_DATA_REQUEST_PARTITION_TABLES,
      ...USER_KEY_PARTITION_TABLES,
      ...ALL_MONTHLY_PARTITION_TABLES.map(config => config.table),
    ]
    expect(Object.keys(PARTITION_DROP_POLICIES).toSorted()).toEqual(tables.toSorted())
    for (const table of tables) {
      expect(PARTITION_DROP_POLICIES[table]).toHaveProperty('minimumRetentionDays')
    }
    for (const config of ALL_MONTHLY_PARTITION_TABLES) {
      expect(PARTITION_DROP_POLICIES[config.table]?.minimumRetentionDays).toBe(
        ['mcp_call_audit_events'].includes(config.table) ? null : config.retentionDays,
      )
    }
    expect(MCP_CALL_AUDIT_PARTITION_TABLES).toContainEqual(
      expect.objectContaining({
        table: 'mcp_call_audit_events',
        retentionDays: 0,
        futureMonths: 2,
      }),
    )
    expect(PARTITION_DROP_POLICIES.mcp_call_audit_events).toEqual({
      minimumRetentionDays: null,
      legalBasis: 'articles/privacy-policy.md',
      legalHoldAccountColumn: 'actor_user_id',
    })
    expect(mcpCallAuditDropPolicy(MCP_CALL_AUDIT_RETENTION.default)?.minimumRetentionDays).toBe(333)
    expect(mcpCallAuditDropPolicy(MCP_CALL_AUDIT_RETENTION.minimum)?.minimumRetentionDays).toBe(90)
    expect(
      mcpCallAuditDropPolicy(MCP_CALL_AUDIT_RETENTION.minimum - 1)?.minimumRetentionDays,
    ).toBeNull()
    expect(
      mcpCallAuditDropPolicy(MCP_CALL_AUDIT_RETENTION.maximum + 1)?.minimumRetentionDays,
    ).toBeNull()
    expect(mcpCallAuditDropPolicy(undefined)?.minimumRetentionDays).toBeNull()
    const overrides = { mcpCallAuditRetentionDays: 180 }
    const resolvedMap = resolvePartitionDropPolicies(overrides)
    for (const table of [MCP_CALL_AUDIT, 'crawls']) {
      expect(resolvePartitionDropPolicy(table, overrides)).toEqual(resolvedMap[table])
    }
    expect(resolvedMap[MCP_CALL_AUDIT]?.minimumRetentionDays).toBe(180)
  })
})

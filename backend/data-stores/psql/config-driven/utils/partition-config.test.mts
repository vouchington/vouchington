import { describe, expect, it } from 'vitest'
import {
  ALL_MONTHLY_PARTITION_TABLES,
  CLASSIFIER_RESULT_PARTITION_TABLES,
  MCP_CALL_AUDIT_PARTITION_TABLES,
  POST_PARTITION_TABLES,
  POST_REVISION_PARTITION_TABLES,
  TOPIC_REVISION_PARTITION_TABLES,
  USER_KEY_PARTITION_TABLES,
  USER_SESSION_PARTITION_TABLES,
  USER_DATA_REQUEST_PARTITION_TABLES,
} from './partition-config.mts'
import {
  MCP_CALL_AUDIT,
  MCP_CALL_AUDIT_RETENTION,
  PARTITION_DROP_POLICIES,
  REVIEW_DISPUTE_HISTORY,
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
        [
          'topic_revisions',
          'post_revisions',
          'post_clearance_changes',
          'community_post_review_changes',
          'review_dispute_lifecycle_changes',
          'mcp_call_audit_events',
          'membership_changes',
        ].includes(config.table)
          ? null
          : (config.retentionDays ?? null),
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
    const overrides = { reviewDisputeRetentionMonths: 24, mcpCallAuditRetentionDays: 180 }
    const resolvedMap = resolvePartitionDropPolicies(overrides)
    for (const table of [REVIEW_DISPUTE_HISTORY, MCP_CALL_AUDIT, 'crawls']) {
      expect(resolvePartitionDropPolicy(table, overrides)).toEqual(resolvedMap[table])
    }
    expect(resolvedMap[MCP_CALL_AUDIT]?.minimumRetentionDays).toBe(180)
    expect(resolvedMap[REVIEW_DISPUTE_HISTORY]?.minimumRetentionMonths).toBe(24)
    for (const table of ['post_clearance_changes', 'community_post_review_changes']) {
      expect(PARTITION_DROP_POLICIES[table]?.minimumRetentionMonths).toBe(72)
      expect(PARTITION_DROP_POLICIES[table]?.legalHoldAccountColumn).toBe('post_author_user_id')
    }
    expect(PARTITION_DROP_POLICIES.post_clearance_changes?.retirementReferenceTables).toEqual([
      'moderation_training_feedbacks',
      'posts',
      'retained_user_identities',
    ])
    expect(
      PARTITION_DROP_POLICIES.community_post_review_changes?.retirementReferenceTables,
    ).toEqual(['communities', 'community_post_reviews', 'retained_user_identities'])
    expect(TOPIC_REVISION_PARTITION_TABLES).toContainEqual(
      expect.objectContaining({ table: 'topic_revisions', retentionDays: 0 }),
    )
    expect(PARTITION_DROP_POLICIES.topic_revisions?.minimumRetentionMonths).toBe(12)
    expect(POST_REVISION_PARTITION_TABLES).toContainEqual(
      expect.objectContaining({ table: 'post_revisions', retentionDays: 0 }),
    )
    expect(PARTITION_DROP_POLICIES.post_revisions).toMatchObject({
      minimumRetentionMonths: 72,
      retirementReferenceTables: ['posts', 'users'],
    })
  })
})

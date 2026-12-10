import { onGracefulShutdown } from '@data-stores/graceful-shutdown'
import { afterAll, describe, expect, it } from 'vitest'
import {
  PARTITION_POLICIES,
  PARTITION_SPLIT_THRESHOLDS,
  UNBOUNDED_UNPARTITIONED_TABLES,
} from '../schema-growth-registry.mts'
import { getSchemaGrowthRegistryCatalog } from '../../../test-helpers/data-stores/psql/schema-growth-registry-catalog.mts'
import { STATIC_IDENTITY_EXCEPTIONS } from '../../../test-helpers/schema-growth-bounded-policies.mts'
import {
  buildSchemaGrowthRegistry,
  NON_DEFAULT_ID_EXCEPTIONS,
  type SchemaIdPolicy,
} from '../../../test-helpers/schema-growth-test-policies.mts'

// Remove each allowance in the PR that converts the table.
const temporaryMonthlyAllowances = {
  7480: [
    'copyright_notice_email_correspondence_reviews',
    'copyright_notice_email_intake_recommendations',
    'copyright_notice_email_intake_reviews',
    'copyright_notice_lifecycle_changes',
    'copyright_notice_submission_assessments',
    'copyright_repeat_infringer_dispositions',
    'copyright_repeat_infringer_reviews',
    'copyright_restriction_administrator_lifts',
    'copyright_territorial_decisions',
    'copyright_territorial_redress_decisions',
  ],
  7498: ['membership_changes', 'review_dispute_lifecycle_changes'],
  7499: [
    'community_post_review_changes',
    'post_clearance_changes',
    'post_revisions',
    'topic_revisions',
  ],
  7500: [
    'ai_usage_records',
    'mcp_call_audit_events',
    'reporting_source_day_events',
    'session_referral_attributions',
  ],
}

describe('PostgreSQL schema growth registry', () => {
  afterAll(async () => {
    await onGracefulShutdown('SIGTERM')
  })

  it('records split thresholds for every partitioned table', () => {
    expect([...PARTITION_SPLIT_THRESHOLDS.keys()].toSorted()).toEqual(
      [...PARTITION_POLICIES.keys()].toSorted(),
    )
    for (const thresholds of PARTITION_SPLIT_THRESHOLDS.values()) {
      expect(thresholds).toEqual({ minimumSplitRows: 10_000_000, highWaterRows: 100_000_000 })
    }
  })

  it('allows monthly partitions only for crawl tables and tracked conversions', () => {
    const monthlyTables = [...PARTITION_POLICIES]
      .filter(([, policy]) => policy.children === 'monthly')
      .map(([table]) => table)

    expect(monthlyTables.toSorted()).toEqual(
      [
        'crawls',
        'crawl_chunks',
        'rss_feed_crawls',
        ...Object.values(temporaryMonthlyAllowances).flat(),
      ].toSorted(),
    )
  })

  it('classifies every logical table and matches its partition strategy', async () => {
    const rows = await getSchemaGrowthRegistryCatalog()

    const unknownIdPolicies: string[] = []
    const tables = new Map(
      rows.map(row => {
        let idPolicy: SchemaIdPolicy = 'no-id'
        let idPolicyRationale = 'The table is keyed by natural, provider, or composite columns.'
        if (STATIC_IDENTITY_EXCEPTIONS.has(row.table_name)) {
          idPolicy = 'static-identity'
          idPolicyRationale = STATIC_IDENTITY_EXCEPTIONS.get(row.table_name)!
        } else if (row.id_type === 'uuid' && row.id_default === 'uuidv7()') {
          idPolicy = 'uuidv7'
          idPolicyRationale = 'Internal row identity uses the repository UUIDv7 default.'
        } else if (NON_DEFAULT_ID_EXCEPTIONS.has(row.table_name)) {
          const exception = NON_DEFAULT_ID_EXCEPTIONS.get(row.table_name)!
          idPolicy = exception.policy
          idPolicyRationale = exception.rationale
        } else if (row.id_type !== null) {
          unknownIdPolicies.push(
            `${row.table_name}.id: type=${row.id_type}, default=${row.id_default ?? '<none>'}`,
          )
        }
        return [row.table_name, { idPolicy, idPolicyRationale }] as const
      }),
    )
    const registry = buildSchemaGrowthRegistry(tables)

    expect(unknownIdPolicies).toEqual([])
    expect(registry.map(({ table }) => table)).toEqual(rows.map(({ table_name }) => table_name))
    expect([...PARTITION_POLICIES.keys()].filter(table => !tables.has(table))).toEqual([])
    expect([...UNBOUNDED_UNPARTITIONED_TABLES.keys()].filter(table => !tables.has(table))).toEqual(
      [],
    )
    expect(
      rows
        .filter(
          ({ partition_strategy }) => partition_strategy === 'l' || partition_strategy === 'r',
        )
        .map(({ table_name }) => table_name),
    ).toEqual([...PARTITION_POLICIES.keys()].toSorted())
    expect(rows.filter(({ partition_strategy }) => partition_strategy === 'l')).toEqual([])
    for (const row of rows) {
      const policy = PARTITION_POLICIES.get(row.table_name)
      if (!policy) continue
      expect(row.partition_strategy).toBe('r')
      expect(row.partition_key).toBe(`RANGE (${policy.key})`)
    }
  })
})

import { entityRelationMetadatum } from '@voucha/types/entities/entity-relations-metadata'
import { describe, expect, it } from 'vitest'
import { buildUnboundedUnpartitionedTables } from './schema-growth-classification.mts'
import {
  EXPLICIT_BOUNDED_TABLES,
  STATIC_IDENTITY_EXCEPTIONS,
} from '../../test-helpers/schema-growth-bounded-policies.mts'
import {
  buildSchemaGrowthRegistry,
  NON_DEFAULT_ID_EXCEPTIONS,
  type SchemaIdPolicy,
} from '../../test-helpers/schema-growth-test-policies.mts'
import { PARTITION_POLICIES, UNBOUNDED_UNPARTITIONED_TABLES } from './schema-growth-registry.mts'
import { EXTRA_UNBOUNDED_TABLES } from './schema-growth-unbounded-extra.mts'
import { CLASSIFIER_RETENTION_POLICIES } from '../../test-helpers/schema-growth-classifier-retention.mts'

const uuidv7Identity = {
  idPolicy: 'uuidv7' as SchemaIdPolicy,
  idPolicyRationale: 'UUIDv7 test identity.',
}

describe('schema growth classification', () => {
  it('builds each explicit unpartitioned rationale class', () => {
    const tables = buildUnboundedUnpartitionedTables(new Set())

    expect(tables.get('communities')).toContain('product adoption')
    expect(tables.get('rss_feed_item_guids')).toContain('Relationship edges')
    expect(tables.has('admin_import_batches')).toBe(false)
    expect(EXPLICIT_BOUNDED_TABLES.has('admin_import_batches')).toBe(true)
    expect(tables.get('web_push_endpoint_owners')).toContain('cross-user endpoint uniqueness')
    expect(tables.get('community_members')).toContain('Relationship edges')
    expect(tables.get(EXTRA_UNBOUNDED_TABLES[0]!)).toContain('owning entity or workflow')
    expect(tables.get('relation__user__category__topic')).toContain('Config-generated')
  })

  it('omits config-generated relations that are already partitioned', () => {
    const relationTables = new Set(entityRelationMetadatum.map(({ table_name }) => table_name))
    const tables = buildUnboundedUnpartitionedTables(relationTables)

    expect([...relationTables].filter(table => tables.has(table))).toEqual([])
  })

  it('publishes the bounded and non-default identity exceptions', () => {
    expect(STATIC_IDENTITY_EXCEPTIONS.get('countries')).toContain('ISO country')
    expect(EXPLICIT_BOUNDED_TABLES.get('migrations')).toContain('checked-in migration')
    for (const table of [
      'email_address_login_tokens',
      'phone_number_login_tokens',
      'authentication_challenges',
      'user_sessions',
      'web_push_subscriptions',
      'auth_session_retention_cleanup_cursors',
    ]) {
      expect(EXPLICIT_BOUNDED_TABLES.has(table)).toBe(true)
      expect(UNBOUNDED_UNPARTITIONED_TABLES.has(table)).toBe(false)
    }
    expect(EXPLICIT_BOUNDED_TABLES.get('notification_push_intents')).toContain(
      'capped daily retention sweeps',
    )
    expect(UNBOUNDED_UNPARTITIONED_TABLES.has('notification_push_intents')).toBe(false)
    expect(
      buildSchemaGrowthRegistry(new Map([['notification_push_intents', uuidv7Identity]])),
    ).toEqual([
      expect.objectContaining({
        table: 'notification_push_intents',
        growth: 'bounded',
        partition: null,
        noPartitionRationale: expect.stringContaining('Pending intents older than 30 days'),
        reconsiderPartitioningWhen: 'If the documented bounded-cardinality invariant changes.',
      }),
    ])
    expect(EXPLICIT_BOUNDED_TABLES.get('notification_push_intent_subscription_receipts')).toContain(
      'cascade',
    )
    expect(EXPLICIT_BOUNDED_TABLES.get('notification_push_intent_retention_cursors')).toContain(
      'checked singleton',
    )
    for (const table of [
      'user_moderation_email_sends',
      'notification_email_retention_cleanup_cursors',
      'amazon_ses_bounce_events',
    ]) {
      expect(EXPLICIT_BOUNDED_TABLES.has(table)).toBe(true)
    }
    expect(UNBOUNDED_UNPARTITIONED_TABLES.has('amazon_ses_address_suppressions')).toBe(true)
    expect(EXPLICIT_BOUNDED_TABLES.has('notifications')).toBe(false)
    expect(NON_DEFAULT_ID_EXCEPTIONS.get('user_sessions')).toMatchObject({ policy: 'uuidv7' })
  })

  it('classifies membership work by its actual retention path', () => {
    for (const table of ['membership_google_play_acknowledgment_work_items']) {
      expect(EXPLICIT_BOUNDED_TABLES.has(table)).toBe(false)
      expect(UNBOUNDED_UNPARTITIONED_TABLES.get(table)).toContain(
        'owning parent is removed; no time-based retention',
      )
    }
    expect(
      EXPLICIT_BOUNDED_TABLES.get('membership_renewal_price_increase_notification_work_items'),
    ).toContain('bounded operational cleanup')
    expect(
      UNBOUNDED_UNPARTITIONED_TABLES.has(
        'membership_renewal_price_increase_notification_work_items',
      ),
    ).toBe(false)
  })

  it('classifies fiscal-retention payment ledgers as bounded, not retention-free', () => {
    for (const table of ['stripe_events', 'membership_refunds']) {
      expect(EXPLICIT_BOUNDED_TABLES.get(table)).toContain('fiscal')
      expect(UNBOUNDED_UNPARTITIONED_TABLES.has(table)).toBe(false)
    }
  })
})

describe('schema growth registry', () => {
  it('sorts and describes partitioned, unpartitioned, and bounded tables', () => {
    const registry = buildSchemaGrowthRegistry(
      new Map([
        ['posts', uuidv7Identity],
        ['communities', uuidv7Identity],
        ['countries', { idPolicy: 'static-identity' as const, idPolicyRationale: 'ISO key.' }],
      ]),
    )

    expect(registry.map(({ table }) => table)).toEqual(['communities', 'countries', 'posts'])
    expect(registry[0]).toMatchObject({
      growth: 'unbounded',
      partition: null,
      reconsiderPartitioningWhen: expect.stringContaining('one million'),
    })
    expect(registry[1]).toMatchObject({
      growth: 'bounded',
      partition: null,
      reconsiderPartitioningWhen: expect.stringContaining('bounded-cardinality'),
    })
    expect(registry[2]).toMatchObject({
      growth: 'unbounded',
      partition: PARTITION_POLICIES.get('posts'),
    })
    expect(registry[2]).not.toHaveProperty('noPartitionRationale')
  })

  it('bounds Stripe processing work while retaining the immutable event ledger', () => {
    expect(EXPLICIT_BOUNDED_TABLES.has('stripe_event_processing_work_items')).toBe(true)
    const [entry] = buildSchemaGrowthRegistry(
      new Map([
        [
          'stripe_event_processing_work_items',
          {
            idPolicy: 'no-id' as const,
            idPolicyRationale: 'The parent Stripe event id is the primary key.',
          },
        ],
      ]),
    )

    expect(entry).toMatchObject({
      growth: 'bounded',
      partition: null,
      noPartitionRationale: expect.stringContaining(
        'stripe_events retain deduplication until their own fiscal retention',
      ),
      reconsiderPartitioningWhen: 'If the documented bounded-cardinality invariant changes.',
    })
    expect(entry?.noPartitionRationale).toContain('terminal work older than 30 days')
  })

  it('keeps global endpoint uniqueness as the partitioning gate for push ownership', () => {
    const [entry] = buildSchemaGrowthRegistry(
      new Map([
        [
          'web_push_endpoint_owners',
          { idPolicy: 'no-id' as const, idPolicyRationale: 'Endpoint digest key.' },
        ],
      ]),
    )

    expect(entry).toMatchObject({
      growth: 'unbounded',
      partition: null,
      noPartitionRationale: expect.stringContaining('cross-user endpoint uniqueness'),
      reconsiderPartitioningWhen: expect.stringContaining('global endpoint uniqueness'),
    })
  })

  it('rejects tables without an explicit growth classification', () => {
    expect(() =>
      buildSchemaGrowthRegistry(new Map([['unclassified_test_table', uuidv7Identity]])),
    ).toThrow('Unclassified schema growth table: unclassified_test_table')
  })

  it('keeps the exported unpartitioned registry populated', () => {
    expect(UNBOUNDED_UNPARTITIONED_TABLES.size).toBeGreaterThan(EXTRA_UNBOUNDED_TABLES.length)
    expect(PARTITION_POLICIES.get('crawls')).toMatchObject({
      strategy: 'RANGE',
      children: 'monthly',
      retentionOwner: 'cleanupPartitions',
      accessClass: 'retention-window',
    })
    expect(PARTITION_POLICIES.get('rss_feed_crawls')).toMatchObject({
      strategy: 'RANGE',
      key: 'id',
      children: 'monthly',
      retentionOwner: 'cleanupPartitions',
      accessClass: 'retention-window',
    })
    expect(PARTITION_POLICIES.get('user_sessions')).toMatchObject({
      accessClass: 'retention-window',
      retentionOwner: 'runDataRetentionCleanup',
    })
    expect(PARTITION_POLICIES.get('ai_usage_records')).toMatchObject({
      key: 'id',
      children: 'default',
      accessClass: 'retention-window',
      retentionOwner: 'runDataRetentionCleanup',
    })
    expect(PARTITION_POLICIES.get('web_push_subscriptions')).toMatchObject({
      accessClass: 'retention-window',
      retentionOwner: 'runDataRetentionCleanup',
    })
    expect(PARTITION_POLICIES.get('relation__post__category__topic__votes')).toMatchObject({
      strategy: 'RANGE',
      key: 'entity_relation_id',
      accessClass: 'target-scoped',
    })
    expect(PARTITION_POLICIES.get('topic_classifier_results')).toMatchObject({
      strategy: 'RANGE',
      key: 'batch_id',
      children: 'default',
      retentionOwner: 'operatorPartitionDrop',
    })
    expect(PARTITION_POLICIES.get('classifier_decision_batch_candidates')).toMatchObject({
      strategy: 'RANGE',
      key: 'batch_id',
      children: 'default',
      retentionOwner: 'operatorPartitionDrop',
    })
    expect(PARTITION_POLICIES.get('story_classifier_results')).toMatchObject({
      strategy: 'RANGE',
      key: 'batch_id',
      children: 'default',
    })
    expect(PARTITION_POLICIES.get('community_prompt_classifier_results')).toMatchObject({
      strategy: 'RANGE',
      key: 'batch_id',
      children: 'default',
    })
    expect(UNBOUNDED_UNPARTITIONED_TABLES.has('classifier_candidate_thresholds')).toBe(true)
    expect(CLASSIFIER_RETENTION_POLICIES.get('classifier_decision_batches')).toMatchObject({
      minimumDays: 90,
      owner: 'data-retention',
    })
  })

  it('classifies RSS feed item identity and content storage separately', () => {
    expect(PARTITION_POLICIES.get('rss_feed_items')).toMatchObject({
      strategy: 'RANGE',
      key: 'id',
      children: 'default',
    })
    expect(UNBOUNDED_UNPARTITIONED_TABLES.get('rss_feed_item_guids')).toContain(
      'Relationship edges',
    )
    expect(UNBOUNDED_UNPARTITIONED_TABLES.has('rss_feed_items')).toBe(false)
    expect(NON_DEFAULT_ID_EXCEPTIONS.get('rss_feed_items')).toMatchObject({ policy: 'uuidv7' })
  })
})

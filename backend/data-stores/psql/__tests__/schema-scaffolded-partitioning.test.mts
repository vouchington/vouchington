import { afterAll, describe, expect, it } from 'vitest'
import { onGracefulShutdown } from '../index.mts'
import { getPartitionRows } from '../../../test-helpers/data-stores/psql/election-schema.mts'

const DEFAULT_HISTORY_PARTITIONS = [
  ['community_post_review_changes', 'community_post_review_changes_default'],
  ['post_clearance_changes', 'post_clearance_changes_default'],
  ['ai_usage_records', 'ai_usage_records__default'],
  ['mcp_call_audit_events', 'mcp_call_audit_events_default'],
  ['reporting_source_day_events', 'reporting_source_day_events_default'],
  ['session_referral_attributions', 'session_referral_attributions_default'],
] as const
const USER_KEY_RANGE_TABLES = [
  ['conversation_messages', 'conversation_id'],
  ['notifications', 'user_id'],
  ['web_push_subscriptions', 'user_id'],
  ['post_feed_shares', 'recipient_user_id'],
  ['rss_feed_item_feed_shares', 'recipient_user_id'],
  ['rss_feed_item_read_states', 'user_id'],
  ['post_read_states', 'user_id'],
] as const

describe('deferred-partition scaffolding', () => {
  afterAll(async () => {
    await onGracefulShutdown()
  })

  it('range-partitions decision and operational histories on id with one DEFAULT child', async () => {
    const rows = await getPartitionRows(DEFAULT_HISTORY_PARTITIONS.map(([table]) => table))
    for (const [table, childName] of DEFAULT_HISTORY_PARTITIONS) {
      expect(rows.filter(row => row.table_name === table)).toEqual([
        {
          table_name: table,
          strategy: 'r',
          partition_key: 'RANGE (id)',
          child_name: childName,
          child_bound: 'DEFAULT',
        },
      ])
    }
  })

  it('range-partitions each user-key growth table with one DEFAULT child', async () => {
    const rows = await getPartitionRows(USER_KEY_RANGE_TABLES.map(([table]) => table))

    for (const [table, partitionKey] of USER_KEY_RANGE_TABLES) {
      expect(rows.filter(row => row.table_name === table)).toEqual([
        {
          table_name: table,
          strategy: 'r',
          partition_key: `RANGE (${partitionKey})`,
          child_name: `${table}__default`,
          child_bound: 'DEFAULT',
        },
      ])
    }
  })
})

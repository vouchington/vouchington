import { afterAll, describe, expect, it } from 'vitest'
import { onGracefulShutdown } from '../index.mts'
import { getPartitionRows } from '../../../test-helpers/data-stores/psql/election-schema.mts'

const DEFAULT_DECISION_HISTORIES = ['community_post_review_changes', 'post_clearance_changes']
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

  it('range-partitions decision histories on id with one DEFAULT child', async () => {
    const rows = await getPartitionRows(DEFAULT_DECISION_HISTORIES)
    for (const table of DEFAULT_DECISION_HISTORIES) {
      expect(rows.filter(row => row.table_name === table)).toEqual([
        {
          table_name: table,
          strategy: 'r',
          partition_key: 'RANGE (id)',
          child_name: `${table}_default`,
          child_bound: 'DEFAULT',
        },
      ])
    }
  })

  it('range-partitions MCP call audit on id with monthly children and no DEFAULT child', async () => {
    const table = 'mcp_call_audit_events'
    const rows = await getPartitionRows([table])
    expect(rows.length).toBeGreaterThan(0)
    for (const child of rows) {
      expect(child).toMatchObject({
        table_name: table,
        strategy: 'r',
        partition_key: 'RANGE (id)',
      })
      expect(child.child_name).toMatch(new RegExp(`^${table}__p_\\d{4}_\\d{2}$`, 'u'))
      expect(child.child_bound).toMatch(/^FOR VALUES FROM \(/u)
    }
  })

  it('routes raw AI usage through explicit monthly id ranges without a DEFAULT child', async () => {
    const rows = await getPartitionRows(['ai_usage_records'])
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every(row => row.partition_key === 'RANGE (id)')).toBe(true)
    expect(rows.every(row => /^ai_usage_records__p_\d{4}_\d{2}$/u.test(row.child_name))).toBe(true)
    expect(rows.every(row => row.child_bound !== 'DEFAULT')).toBe(true)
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

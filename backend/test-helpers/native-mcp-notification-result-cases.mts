import type { McpResultFixtureCase } from './native-mcp-option-result-cases.mts'

const createdAt = '2026-10-09T00:00:00.000Z'
const idFor = (index: number) => `0198ffff-0000-7000-8000-${String(index).padStart(12, '0')}`

function follow(index: number) {
  return {
    __entity_type: 'notification',
    id: idFor(100 - index),
    actor_user_id: idFor(200 - index),
    user_id: idFor(1),
    kind: 'follow',
    entity_type: 'follow',
    params: {},
    created_at: createdAt,
    updated_at: createdAt,
    read_at: null,
    pushed_at: null,
    event_key: null,
    community_application_id: null,
    community_id: null,
    conversation_id: null,
    copyright_notice_delivery_work_item_id: null,
    copyright_notice_id: null,
    household_id: null,
    moderation_appeal_id: null,
    moderation_report_id: null,
    post_id: null,
    review_dispute_id: null,
    rss_feed_item_id: null,
    sent_by_id: null,
    target_entity: null,
    target_intent: null,
    top_post_id: null,
    user_warning_id: null,
  }
}

function unread(name: string, count: number, capped: boolean): McpResultFixtureCase {
  // The summary previews the ten newest unread notifications, independently of the count cap.
  const preview = Array.from({ length: Math.min(10, count) }, (_, index) => follow(index))
  return {
    id: `native.mcp.read-my-notifications.unread-${name}`,
    tool: 'read_my_notifications',
    arguments: { option: 'unread', arguments: {} },
    structuredContent: {
      success: true,
      unread_count: count,
      unread_count_capped: capped,
      results: preview.map(({ id, __entity_type, read_at }) => ({ __entity_type, id, read_at })),
      notifications: Object.fromEntries(preview.map(item => [item.id, item])),
      actors: Object.fromEntries(
        preview.map(({ actor_user_id: id }, index) => [id, { id, username: `example${index}` }]),
      ),
      communities: {},
      posts: {},
      rss_feed_items: {},
      copyright_notices: {},
      public_texts: {},
    },
  }
}

export const notificationMcpResultCases = [
  unread('empty', 0, false),
  unread('exact', 1, false),
  unread('capped', 99, true),
]

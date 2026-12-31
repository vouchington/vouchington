import { BASE_COLUMNS, type AnalyticsTableDefinition } from './table-columns.mts'
import type { AnalyticsTableName } from './tables.mts'

export const WEB_TABLE_DEFINITIONS = {
  web_page_view: {
    columns: [
      ...BASE_COLUMNS,
      { name: 'page_kind', type: 'string', required: true },
      { name: 'page_id', type: 'string', required: false },
      { name: 'session_id', type: 'string', required: false },
      { name: 'user_id', type: 'string', required: false },
      { name: 'referrer', type: 'string', required: false },
      { name: 'utm_source', type: 'string', required: false },
      { name: 'utm_medium', type: 'string', required: false },
      { name: 'utm_campaign', type: 'string', required: false },
      { name: 'utm_content', type: 'string', required: false },
    ],
  },
  web_click: {
    columns: [
      ...BASE_COLUMNS,
      { name: 'page_kind', type: 'string', required: true },
      { name: 'page_id', type: 'string', required: false },
      { name: 'target_kind', type: 'string', required: true },
      { name: 'target_id', type: 'string', required: false },
      { name: 'group_member_id', type: 'string', required: false },
      { name: 'session_id', type: 'string', required: false },
      { name: 'user_id', type: 'string', required: false },
    ],
    knownDifferences: ['column-optional:page_id', 'column-optional:session_id'],
  },
  web_interaction: {
    columns: [
      ...BASE_COLUMNS,
      { name: 'interaction', type: 'string', required: true },
      { name: 'method', type: 'string', required: false },
      { name: 'target_kind', type: 'string', required: false },
      { name: 'target_id', type: 'string', required: false },
      { name: 'search_kind', type: 'string', required: false },
      { name: 'search_text', type: 'string', required: false },
      { name: 'filter_name', type: 'string', required: false },
      { name: 'filter_value', type: 'string', required: false },
      { name: 'session_id', type: 'string', required: true },
      { name: 'user_id', type: 'string', required: false },
    ],
  },
  web_impression: {
    columns: [
      ...BASE_COLUMNS,
      { name: 'list_kind', type: 'string', required: true },
      { name: 'list_id', type: 'string', required: false },
      { name: 'item_kind', type: 'string', required: true },
      { name: 'item_id', type: 'string', required: true },
      { name: 'position', type: 'int', required: true },
      { name: 'session_id', type: 'string', required: true },
      { name: 'user_id', type: 'string', required: false },
    ],
  },
  auth_sessions: {
    columns: [
      ...BASE_COLUMNS,
      { name: 'event_type', type: 'string', required: true },
      { name: 'device_id', type: 'string', required: true },
      { name: 'session_id', type: 'string', required: true },
      { name: 'user_id', type: 'string', required: false },
      { name: 'authenticated', type: 'boolean', required: true },
    ],
  },
} as const satisfies Partial<Record<AnalyticsTableName, AnalyticsTableDefinition>>

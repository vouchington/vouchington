import { BASE_COLUMNS, type AnalyticsTableDefinition } from './table-columns.mts'
import type { AnalyticsTableName } from './tables.mts'

export const API_TABLE_DEFINITIONS = {
  contribution_admission: {
    columns: [
      ...BASE_COLUMNS,
      { name: 'source', type: 'string', required: true },
      { name: 'identity_origin', type: 'string', required: true },
      { name: 'outcome', type: 'string', required: true },
      { name: 'duration_ms', type: 'long', required: true },
    ],
  },
  api_usage: {
    columns: [
      ...BASE_COLUMNS,
      { name: 'surface', type: 'string', required: true },
      { name: 'credential', type: 'string', required: true },
      { name: 'user_id', type: 'string', required: false },
      { name: 'api_key_id', type: 'string', required: false },
      { name: 'oauth_client_id', type: 'string', required: false },
      { name: 'oauth_grant_id', type: 'string', required: false },
      { name: 'plan', type: 'string', required: true },
      { name: 'scope_class', type: 'string', required: true },
      { name: 'unit', type: 'string', required: true },
      { name: 'units', type: 'int', required: true },
      { name: 'status_code', type: 'int', required: true },
      { name: 'quota_limit', type: 'int', required: true },
      { name: 'duration_ms', type: 'long', required: true },
    ],
  },
  mcp_tool_call: {
    columns: [
      ...BASE_COLUMNS,
      { name: 'audience', type: 'string', required: true },
      { name: 'credential', type: 'string', required: true },
      { name: 'user_id', type: 'string', required: true },
      { name: 'api_key_id', type: 'string', required: false },
      { name: 'oauth_client_id', type: 'string', required: false },
      { name: 'oauth_grant_id', type: 'string', required: false },
      { name: 'plan', type: 'string', required: true },
      { name: 'request_event_id', type: 'string', required: true },
      { name: 'batch_size', type: 'int', required: true },
      { name: 'batch_index', type: 'int', required: true },
      { name: 'tool', type: 'string', required: false },
      { name: 'option', type: 'string', required: false },
      { name: 'jsonrpc_method', type: 'string', required: false },
      { name: 'outcome', type: 'string', required: true },
      { name: 'duration_ms', type: 'long', required: false },
    ],
  },
} as const satisfies Partial<Record<AnalyticsTableName, AnalyticsTableDefinition>>

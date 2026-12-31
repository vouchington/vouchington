import { BASE_COLUMNS, type AnalyticsTableDefinition } from './table-columns.mts'
import type { AnalyticsTableName } from './tables.mts'

export const SERVICE_TABLE_DEFINITIONS = {
  crawler_requests: {
    columns: [
      ...BASE_COLUMNS,
      { name: 'event_type', type: 'string', required: true },
      { name: 'crawler_type', type: 'string', required: true },
      { name: 'domain', type: 'string', required: true },
      { name: 'status_code', type: 'int', required: false },
      { name: 'success', type: 'boolean', required: true },
      { name: 'error_type', type: 'string', required: false },
      { name: 'duration_ms', type: 'long', required: true },
      { name: 'retry_after_ms', type: 'long', required: false },
      { name: 'remaining_ms', type: 'long', required: false },
    ],
  },
  valkey_cache_calls: {
    columns: [
      ...BASE_COLUMNS,
      { name: 'cache_name', type: 'string', required: true },
      { name: 'batch', type: 'boolean', required: true },
      { name: 'hits', type: 'long', required: true },
      { name: 'misses', type: 'long', required: true },
      { name: 'bloom_misses', type: 'long', required: true },
      { name: 'duration_ms', type: 'long', required: true },
    ],
  },
  queue_jobs: {
    columns: [
      ...BASE_COLUMNS,
      { name: 'queue', type: 'string', required: true },
      { name: 'job', type: 'string', required: true },
      { name: 'event', type: 'string', required: true },
      { name: 'count', type: 'long', required: false },
      { name: 'duration_ms', type: 'long', required: false },
    ],
  },
  queue_workers: {
    columns: [
      ...BASE_COLUMNS,
      { name: 'queue', type: 'string', required: true },
      { name: 'event', type: 'string', required: true },
    ],
  },
  rss_feed_processing: {
    columns: [
      ...BASE_COLUMNS,
      { name: 'event_type', type: 'string', required: true },
      { name: 'rss_feed_id', type: 'string', required: true },
      { name: 'total_parsed_items', type: 'long', required: true },
      { name: 'valid_items_before_cap', type: 'long', required: true },
      { name: 'returned_items', type: 'long', required: true },
      { name: 'item_cap', type: 'long', required: true },
      { name: 'item_truncated_count', type: 'long', required: true },
      { name: 'category_cap', type: 'long', required: true },
      { name: 'category_truncated_item_count', type: 'long', required: true },
      { name: 'category_truncated_count', type: 'long', required: true },
    ],
  },
  ai_calls: {
    columns: [
      ...BASE_COLUMNS,
      { name: 'kind', type: 'string', required: true },
      { name: 'service', type: 'string', required: false },
      { name: 'model', type: 'string', required: false },
      { name: 'entity_type', type: 'string', required: false },
      { name: 'error_type', type: 'string', required: false },
      { name: 'tokens', type: 'long', required: false },
      { name: 'duration_ms', type: 'long', required: false },
      { name: 'invocation', type: 'string', required: false },
      { name: 'reason', type: 'string', required: false },
    ],
  },
} as const satisfies Partial<Record<AnalyticsTableName, AnalyticsTableDefinition>>

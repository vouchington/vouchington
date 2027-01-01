import { BASE_COLUMNS, type AnalyticsTableDefinition } from './table-columns.mts'
import type { AnalyticsTableName } from './tables.mts'

export const PG_TABLE_DEFINITIONS = {
  pg_query_timing: {
    columns: [
      ...BASE_COLUMNS,
      { name: 'annotation', type: 'string', required: true },
      { name: 'pool', type: 'string', required: true },
      { name: 'duration_ms', type: 'double', required: true },
      { name: 'row_count', type: 'long', required: true },
      { name: 'error', type: 'boolean', required: true },
      { name: 'cursor_batches', type: 'long', required: false },
      { name: 'pipelined', type: 'boolean', required: false },
      { name: 'batch_size', type: 'long', required: false },
    ],
  },
  pg_pool_stats: {
    columns: [
      ...BASE_COLUMNS,
      { name: 'pool', type: 'string', required: true },
      { name: 'total', type: 'long', required: true },
      { name: 'idle', type: 'long', required: true },
      { name: 'waiting', type: 'long', required: true },
      { name: 'max', type: 'long', required: true },
    ],
  },
  pg_vote_drift: {
    columns: [
      ...BASE_COLUMNS,
      { name: 'entity_table', type: 'string', required: true },
      { name: 'sampled', type: 'long', required: true },
      { name: 'drifted', type: 'long', required: true },
      { name: 'sample_entity_id', type: 'string', required: false },
      { name: 'inspected', type: 'long', required: false },
      { name: 'capped', type: 'long', required: false },
    ],
    knownDifferences: ['column-optional:inspected', 'column-optional:capped'],
  },
} as const satisfies Partial<Record<AnalyticsTableName, AnalyticsTableDefinition>>

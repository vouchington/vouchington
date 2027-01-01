import type { QueryOptions } from '@data-stores/psql/types'
import type { SQLStatement } from 'sql-template-strings'
import { HNSW_SEARCH_BASE_SETTINGS, read, readWithHnswSettings } from '@data-stores/psql'

export const SEMANTIC_POST_SEARCH_SETTINGS = {
  ...HNSW_SEARCH_BASE_SETTINGS,
  'hnsw.ef_search': '100',
} as const

export async function executePostSearchQuery<Row extends object = Record<string, unknown>>(
  query: SQLStatement,
  hasSemanticSearch: boolean,
  options: Pick<QueryOptions, 'query'> & { firstVectorWindowOnly?: boolean } = {},
) {
  if (!hasSemanticSearch) return read<Row>(query, options)
  // Suggestions may underfill. Avoid resuming the scan through thousands of distant rows.
  const settings = options.firstVectorWindowOnly
    ? { ...SEMANTIC_POST_SEARCH_SETTINGS, 'hnsw.iterative_scan': 'off' as const }
    : SEMANTIC_POST_SEARCH_SETTINGS
  return readWithHnswSettings<Row>(query, settings, options.query)
}

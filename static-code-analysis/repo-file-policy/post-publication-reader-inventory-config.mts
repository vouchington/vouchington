import type { SqlRelationsOptions, SqlRelationsUnresolvedReason } from 'no-mistakes'
import type {
  ReaderSourceAnalysisOptions,
  ReaderSqlTemplateOptions,
} from 'vouchington-tooling/post-publication-inventory'

export const readerExecutors = ['read', 'write', 'query', 'readStream', 'explainAnalyze']

export const SQL_TEMPLATE_OPTIONS: ReaderSqlTemplateOptions = {
  templateTag: 'sql',
  appendMethod: 'append',
  placeholderPrefix: 'reader_inventory_placeholder_',
  executorImports: new Map([['@data-stores/psql', new Set(readerExecutors)]]),
}

export const POST_RELATION_OPTIONS = {
  sqlTags: [{ module: 'sql-template-strings', name: 'default' }],
  importSpecifier: '@data-stores/psql',
  extraExecutorNames: [
    'readPool',
    'writePool',
    'readStream',
    'explainAnalyze',
    'createAsyncGeneratorFromCursor',
    'readWithHnswSettings',
  ],
  executorFactoryNames: [
    'beginTransaction',
    'beginBoundedTransaction',
    'checkoutPoolClient',
    'getTransactionClient',
  ],
  executorTypeNames: [
    'TransactionQuery',
    'QueryExecutor',
    'OwnedTransaction',
    'PoolClient',
    'QueryOptions',
  ],
  relations: ['posts', 'view_posts', 'story_posts'],
} satisfies Omit<SqlRelationsOptions, 'files' | 'root'>

export const POST_QUALIFIERS: ReadonlySet<string> = new Set([
  'post',
  'posts',
  'view_posts',
  'story_posts',
])

/** Nothing in the file, or in the template, was read, so a reader there would go unseen. */
export const UNREADABLE_REASONS: ReadonlySet<SqlRelationsUnresolvedReason> = new Set([
  'unreadable-file',
  'unsupported-file',
  'parse-error',
  'unknown-tag',
])

export function readerSourceOptions(symbols: string[]): ReaderSourceAnalysisOptions {
  const canonicalImports = new Map(symbols.map(symbol => [symbol, allowedImportSources(symbol)]))
  return {
    canonicalImports,
    sql: SQL_TEMPLATE_OPTIONS,
    ignoredCall: 'ignore',
    candidateIdProperty: 'id',
  }
}

function allowedImportSources(symbol: string): Set<string> {
  if (symbol === 'buildDirectPostEligibilityFilter') {
    return new Set(['@modules/feed-query-builders', './post-publication-eligibility.mts'])
  }
  if (symbol === 'buildDirectPostAccessFilter') return new Set(['./direct-access-filter.mts'])
  if (symbol === 'buildPublicPostEligibilityFilter') {
    return new Set(['@modules/feed-query-builders', './post-publication-eligibility.mts'])
  }
  if (symbol === 'buildViewerPostDiscoveryEligibilityFilter') {
    return new Set(['@modules/feed-query-builders', './post-publication-eligibility.mts'])
  }
  return new Set()
}

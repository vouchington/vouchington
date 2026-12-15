/** Inbound foreign key cleanups that partition retirement runs before the detach. */

/**
 * App-run cleanup of one inbound foreign key, run before the partition detaches: DETACH refuses
 * while a referencing row exists, and DROP never fires ON DELETE actions. Identifiers come only
 * from these typed, closed lists. Statements take row locks only, never a table lock.
 */
export type PreDetachReferenceCleanup =
  | {
      /** Referencing table; its `column` references the retiring parent's partition key. */
      table: string
      action: 'set-null'
      column: string
      /** Primary key columns on `table` for deterministic bounded drain batches. */
      keyColumns: readonly [string, ...string[]]
      /** In-lock backstop query annotation comment, without comment markers. */
      annotation: string
      /** Unlocked bounded drain query annotation comment, without comment markers. */
      drainAnnotation: string
    }
  | {
      table: string
      action: 'delete'
      /** Referencing column and the retiring parent's column it references, per FK column. */
      columns: readonly [
        readonly [column: string, parentColumn: string],
        ...(readonly [column: string, parentColumn: string])[],
      ]
      /** Primary key columns on `table` for bounded drain batches; omit only when `table` has no PK (`ctid`). */
      keyColumns?: readonly [string, ...string[]]
      /** In-lock backstop query annotation comment, without comment markers. */
      annotation: string
      /** Unlocked bounded drain query annotation comment, without comment markers. */
      drainAnnotation: string
    }

const CRAWL_CHUNK_REFERENCE_CLEANUPS: readonly PreDetachReferenceCleanup[] = [
  {
    table: 'gemini_embedding_batch_entities',
    action: 'delete',
    columns: [
      ['crawl_id', 'crawl_id'],
      ['crawl_order_index', 'order_index'],
    ],
    annotation: 'retireMonthlyPartition:deleteChunkBatchEntities',
    drainAnnotation: 'drainMonthlyPartitionReferences:deleteChunkBatchEntities',
  },
]

const CRAWL_REFERENCE_CLEANUPS: readonly PreDetachReferenceCleanup[] = [
  {
    table: 'gemini_embedding_batches',
    action: 'set-null',
    column: 'crawl_id',
    keyColumns: ['id'],
    annotation: 'retireMonthlyPartition:clearBatchCrawls',
    drainAnnotation: 'drainMonthlyPartitionReferences:clearBatchCrawls',
  },
  {
    table: 'user_referral_program_links',
    action: 'set-null',
    column: 'last_crawl_id',
    keyColumns: ['id'],
    annotation: 'retireMonthlyPartition:clearReferralCrawls',
    drainAnnotation: 'drainMonthlyPartitionReferences:clearReferralCrawls',
  },
  {
    table: 'user_rss_feed_import_row_discoveries',
    action: 'set-null',
    column: 'crawl_id',
    keyColumns: ['import_row_id', 'discovery_url_id'],
    annotation: 'retireMonthlyPartition:clearImportDiscoveryCrawls',
    drainAnnotation: 'drainMonthlyPartitionReferences:clearImportDiscoveryCrawls',
  },
  // Also handles chunks whose partition was retained after an earlier retirement failure.
  // Row deletion cascades to embedding batch entities before the crawls parent is detached.
  {
    table: 'crawl_chunks',
    action: 'delete',
    columns: [['crawl_id', 'id']],
    keyColumns: ['crawl_id', 'order_index'],
    annotation: 'retireMonthlyPartition:deleteCrawlChunks',
    drainAnnotation: 'drainMonthlyPartitionReferences:deleteCrawlChunks',
  },
]

/** Declared cleanups by partition parent. */
export const PRE_DETACH_REFERENCE_CLEANUPS: Readonly<
  Record<string, readonly PreDetachReferenceCleanup[] | undefined>
> = { crawls: CRAWL_REFERENCE_CLEANUPS, crawl_chunks: CRAWL_CHUNK_REFERENCE_CLEANUPS }

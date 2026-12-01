/** Inbound foreign key cleanups that partition retirement runs before the detach. */

/**
 * App-run cleanup of one inbound foreign key, run before the partition detaches: DETACH refuses
 * while a referencing row exists, and DROP never fires ON DELETE actions. Identifiers come only
 * from these typed, closed lists. Statements take row locks only, never a table lock.
 */
export type PreDetachReferenceCleanup =
  | {
      /** Referencing table; its `column` references the retiring parent's `id`. */
      table: string
      action: 'set-null'
      column: string
      /** Query annotation comment, without the comment markers. */
      annotation: string
    }
  | {
      table: string
      action: 'delete'
      /** Referencing column and the retiring parent's column it references, per FK column. */
      columns: readonly (readonly [column: string, parentColumn: string])[]
      annotation: string
    }

const CRAWL_CHUNK_REFERENCE_CLEANUPS: readonly PreDetachReferenceCleanup[] = [
  {
    table: 'bedrock_embedding_batch_entities',
    action: 'delete',
    columns: [
      ['crawl_id', 'crawl_id'],
      ['crawl_order_index', 'order_index'],
    ],
    annotation: 'retireMonthlyPartition:deleteBedrockChunkBatchEntities',
  },
  {
    table: 'gemini_embedding_batch_entities',
    action: 'delete',
    columns: [
      ['crawl_id', 'crawl_id'],
      ['crawl_order_index', 'order_index'],
    ],
    annotation: 'retireMonthlyPartition:deleteChunkBatchEntities',
  },
]

const CRAWL_REFERENCE_CLEANUPS: readonly PreDetachReferenceCleanup[] = [
  {
    table: 'bedrock_embedding_batches',
    action: 'set-null',
    column: 'crawl_id',
    annotation: 'retireMonthlyPartition:clearBedrockBatchCrawls',
  },
  {
    table: 'gemini_embedding_batches',
    action: 'set-null',
    column: 'crawl_id',
    annotation: 'retireMonthlyPartition:clearBatchCrawls',
  },
  {
    table: 'user_referral_program_links',
    action: 'set-null',
    column: 'last_crawl_id',
    annotation: 'retireMonthlyPartition:clearReferralCrawls',
  },
  {
    table: 'user_rss_feed_import_row_discoveries',
    action: 'set-null',
    column: 'crawl_id',
    annotation: 'retireMonthlyPartition:clearImportDiscoveryCrawls',
  },
]

/** Declared cleanups by partition parent. */
export const PRE_DETACH_REFERENCE_CLEANUPS: Readonly<
  Record<string, readonly PreDetachReferenceCleanup[] | undefined>
> = { crawls: CRAWL_REFERENCE_CLEANUPS, crawl_chunks: CRAWL_CHUNK_REFERENCE_CLEANUPS }

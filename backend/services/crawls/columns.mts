import type { CrawlBasic } from './types.mts'

// Every stored CrawlBasic column and nothing else. `__entity_type` is not a column;
// mapCrawlBasicRow adds it after the read.
export const crawlBasicColumns =
  'id, url_id, hostname_crawler_configuration_id, created_at, last_modified_at, etag, html_sha256, html_snapshot_uploaded_at, request_headers, response_headers, response_status_code, redirect_url_id, network_error, completed_at, embeddings_generated_at, has_pending_embeddings, markdown, title, links, meta_tags, embed_metadata, embed_oembed_url, embed_oembed_resolved_at, language'

// Pick rejects unknown columns. The mapper's return type requires every stored field.
type ColumnNames<List extends string> = List extends `${infer Head}, ${infer Tail}`
  ? Head | ColumnNames<Tail>
  : List
type CrawlBasicRow = Pick<Omit<CrawlBasic, '__entity_type'>, ColumnNames<typeof crawlBasicColumns>>

export function mapCrawlBasicRow(row: CrawlBasicRow): CrawlBasic {
  return {
    __entity_type: 'crawl',
    ...row,
  }
}

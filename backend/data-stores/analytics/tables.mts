export * from './table-records.mts'
export * from './table-records-pg.mts'
export * from './table-records-crawler.mts'
export * from './table-records-web.mts'

import type { McpToolCallRecord } from './table-records-mcp.mts'
import type { CrawlerRequestRecord } from './table-records-crawler.mts'
import type {
  ValkeyCacheCallRecord,
  QueueJobRecord,
  QueueWorkerRecord,
  RssFeedProcessingRecord,
  AICallRecord,
  AuthSessionRecord,
  ContributionAdmissionRecord,
  ApiUsageRecord,
} from './table-records.mts'
import type {
  WebPageViewRecord,
  WebClickRecord,
  WebInteractionRecord,
  WebImpressionRecord,
} from './table-records-web.mts'
import type {
  PgQueryTimingRecord,
  PgPoolStatsRecord,
  PgVoteDriftRecord,
} from './table-records-pg.mts'

export type { McpToolCallRecord }

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

export interface AnalyticsTableRegistry {
  crawler_requests: CrawlerRequestRecord
  valkey_cache_calls: ValkeyCacheCallRecord
  queue_jobs: QueueJobRecord
  queue_workers: QueueWorkerRecord
  rss_feed_processing: RssFeedProcessingRecord
  ai_calls: AICallRecord
  web_page_view: WebPageViewRecord
  web_click: WebClickRecord
  web_interaction: WebInteractionRecord
  web_impression: WebImpressionRecord
  auth_sessions: AuthSessionRecord
  contribution_admission: ContributionAdmissionRecord
  api_usage: ApiUsageRecord
  mcp_tool_call: McpToolCallRecord
  pg_query_timing: PgQueryTimingRecord
  pg_pool_stats: PgPoolStatsRecord
  pg_vote_drift: PgVoteDriftRecord
}

export type AnalyticsTableName = keyof AnalyticsTableRegistry

export const ANALYTICS_TABLES: AnalyticsTableName[] = [
  'crawler_requests',
  'valkey_cache_calls',
  'queue_jobs',
  'queue_workers',
  'rss_feed_processing',
  'ai_calls',
  'web_page_view',
  'web_click',
  'web_interaction',
  'web_impression',
  'auth_sessions',
  'contribution_admission',
  'api_usage',
  'mcp_tool_call',
  'pg_query_timing',
  'pg_pool_stats',
  'pg_vote_drift',
]

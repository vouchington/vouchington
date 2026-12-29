import type { ClickFields, InteractionEvent } from '@ts-shared/utils/analytics-event'

/** Shared fields present in every analytics record. */
export interface AnalyticsBaseRecord {
  event_time: Date
  /** Partition key, YYYY-MM-DD */
  event_date: string
  /** UUID */
  event_id: string
  env: string
}

// ---------------------------------------------------------------------------
// valkey_cache_calls
// ---------------------------------------------------------------------------

export interface ValkeyCacheCallRecord extends AnalyticsBaseRecord {
  cache_name: string
  batch: boolean
  hits: number
  misses: number
  bloom_misses: number
  duration_ms: number
}

// ---------------------------------------------------------------------------
// queue_jobs
// ---------------------------------------------------------------------------

export interface QueueJobRecord extends AnalyticsBaseRecord {
  queue: string
  job: string
  event:
    | 'enqueued'
    | 'active'
    | 'completed'
    | 'failed'
    | 'paused'
    | 'resumed'
    | 'stalled'
    | 'progress'
  count?: number
  duration_ms?: number
}

// ---------------------------------------------------------------------------
// queue_workers
// ---------------------------------------------------------------------------

export interface QueueWorkerRecord extends AnalyticsBaseRecord {
  queue: string
  event: string
}

// ---------------------------------------------------------------------------
// rss_feed_processing
// ---------------------------------------------------------------------------

export interface RssFeedProcessingRecord extends AnalyticsBaseRecord {
  event_type: 'truncated'
  rss_feed_id: string
  total_parsed_items: number
  valid_items_before_cap: number
  returned_items: number
  item_cap: number
  item_truncated_count: number
  category_cap: number
  category_truncated_item_count: number
  category_truncated_count: number
}

// ---------------------------------------------------------------------------
// ai_calls
// ---------------------------------------------------------------------------

interface AIEmbeddingRecord extends AnalyticsBaseRecord {
  kind: 'embedding'
  service: string
  model: string
  entity_type?: string
  error_type?: string
  tokens: number
  duration_ms: number
  invocation?: 'single' | 'batch'
}

interface AIModerationRecord extends AnalyticsBaseRecord {
  kind: 'moderation'
  service: string
  model: string
  tokens: number
  duration_ms: number
  error_type?: string
}

interface AIEmbeddingShortCircuitRecord extends AnalyticsBaseRecord {
  kind: 'embedding_short_circuit'
  reason: string
  entity_type: string
}

export type AICallRecord = AIEmbeddingRecord | AIModerationRecord | AIEmbeddingShortCircuitRecord

// ---------------------------------------------------------------------------
// web_page_view
// ---------------------------------------------------------------------------

export interface WebPageViewRecord extends AnalyticsBaseRecord {
  page_kind: 'landing_page' | 'topic' | 'post' | 'rss_feed_item' | 'rss_feed' | 'user'
  page_id?: string
  session_id?: string
  user_id?: string
  referrer?: string
  utm_source?: string
  utm_medium?: string
  utm_campaign?: string
  utm_content?: string
}

// ---------------------------------------------------------------------------
// web_click
// ---------------------------------------------------------------------------

export type WebClickRecord = AnalyticsBaseRecord &
  ClickFields & {
    session_id: string
    user_id?: string
  }

// ---------------------------------------------------------------------------
// web_interaction
// ---------------------------------------------------------------------------

export type WebInteractionRecord = AnalyticsBaseRecord & {
  interaction: InteractionEvent['type']
  session_id: string
  user_id?: string
  method?: 'click' | 'button' | 'key'
  target_kind?: 'rss_feed_item' | 'post'
  target_id?: string
  search_kind?: string
  search_text?: string
  filter_name?: string
  filter_value?: string
}

// ---------------------------------------------------------------------------
// auth_sessions
// ---------------------------------------------------------------------------

export interface AuthSessionRecord extends AnalyticsBaseRecord {
  event_type: 'created' | 'refreshed_authenticated' | 'refreshed_anonymous'
  device_id: string
  session_id: string
  user_id?: string
  authenticated: boolean
}

// ---------------------------------------------------------------------------
// contribution_admission
// ---------------------------------------------------------------------------

export interface ContributionAdmissionRecord extends AnalyticsBaseRecord {
  source: string
  identity_origin: 'caller_supplied' | 'server_generated'
  outcome: 'created' | 'replay' | 'mismatch' | 'in_progress' | 'failed'
  duration_ms: number
}

// ---------------------------------------------------------------------------
// api_usage
// ---------------------------------------------------------------------------

/**
 * One row per metered API request, attributed to the validated identity (owner user plus the API
 * key id, OAuth client and grant, or session), never to a secret. Anonymous REST rows carry no
 * IP address, device id, session id or user id.
 */
export interface ApiUsageRecord extends AnalyticsBaseRecord {
  surface: 'mcp_user' | 'mcp_admin' | 'rest_user' | 'rest_anonymous'
  credential: 'api_key' | 'oauth' | 'session' | 'anonymous'
  /** Validated owner; absent only for `credential: 'anonymous'` */
  user_id?: string
  /** api_keys row id; set only for `credential: 'api_key'` */
  api_key_id?: string
  /** Public OAuth client_id; set only for `credential: 'oauth'` */
  oauth_client_id?: string
  /** oauth_grants row id; set only for `credential: 'oauth'` */
  oauth_grant_id?: string
  plan: 'free' | 'plus' | 'pro'
  scope_class: 'read' | 'write'
  unit: 'request'
  /** Billable units: 1 for a served 2xx/4xx response, 0 for a 429 or an actual 5xx. */
  units: number
  status_code: number
  /** Requests per 15 minutes for this surface, plan and scope class; a reference for `rest_anonymous`. */
  quota_limit: number
  duration_ms: number
}

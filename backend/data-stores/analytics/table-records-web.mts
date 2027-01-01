import type { ClientFamily, ClientPlatform } from '@ts-shared/request-client-info'
import type {
  ClickFields,
  ImpressionFields,
  InteractionEvent,
} from '@ts-shared/utils/analytics-event'
import type { AnalyticsBaseRecord } from './table-records.mts'

// ---------------------------------------------------------------------------
// web_page_view
// ---------------------------------------------------------------------------

/** The app that sent the event, as it declared itself; absent when it sent no valid client headers. */
export interface EventClientFields {
  client?: ClientFamily
  platform?: ClientPlatform
  app_version?: string
}

export interface WebPageViewRecord extends AnalyticsBaseRecord, EventClientFields {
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
// Reader events

interface ReaderRecord extends AnalyticsBaseRecord, EventClientFields {
  session_id: string
  user_id?: string
}

export type WebClickRecord = ReaderRecord & ClickFields
export type WebImpressionRecord = ReaderRecord & ImpressionFields

export type WebInteractionRecord = ReaderRecord & {
  interaction: InteractionEvent['type']
  method?: 'click' | 'button' | 'key'
  target_kind?: 'rss_feed_item' | 'post'
  target_id?: string
  search_kind?: string
  search_text?: string
  filter_name?: string
  filter_value?: string
}

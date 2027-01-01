import {
  disputeAnnotationsConfig,
  disputeAnnotationsMaxValues,
} from '@services/review-disputes/annotation-limits'
import { searchParamsConfig, searchParamsMaxValues } from '@services/search-params/config'
import { mcpToolsWorkConfig, mcpToolsWorkMaxValues } from '@services/mcp-work-config'
import { defineBoundedWorkNamespace } from './registry-bounded-work-entry.mts'
import {
  postPublicationWorkConfig,
  postPublicationWorkMaxValues,
} from '@services/post-publication/work-limits'
import {
  rssFeedItemsWorkConfig,
  rssFeedItemsWorkMaxValues,
} from '@services/rss-feed-items/work-limits'
import {
  rssFeedItemIngestionConfig,
  rssFeedItemIngestionMaxValues,
} from '@services/rss-feed-items/processing-limits'
import { rssFeedsWorkConfig, rssFeedsWorkMaxValues } from '@services/rss-feeds/work-limits'
import {
  notificationsWorkConfig,
  notificationsWorkMaxValues,
  notificationsWorkMinValues,
} from '@services/notifications/work-limits'
import { bookmarksWorkConfig, bookmarksWorkMaxValues } from '@services/bookmarks/work-limits'

export const backgroundWorkRegistryEntries5 = {
  'post-publication-work-config': defineBoundedWorkNamespace({
    namespace: 'post-publication-work-config',
    config: postPublicationWorkConfig,
    label: 'Post publication',
    maxValues: postPublicationWorkMaxValues,
    descriptions: {
      capture_batch_size: 'Capture batch size for post publication processing.',
      effect_payload_key_batch_size: 'Maximum captured keys in one direct publication job.',
      rss_feed_hard_delete_capture_batch_size: 'RSS feed hard delete page size.',
      topic_alias_unlink_page_size: 'Topic alias unlink page size for post publication processing.',
      topic_alias_unlink_page_concurrency:
        'Topic alias unlink page concurrency for post publication processing.',
      topic_alias_unlink_recovery_concurrency:
        'Topic alias unlink recovery concurrency for post publication processing.',
    },
  }),
  'rss-feed-items-work-config': defineBoundedWorkNamespace({
    namespace: 'rss-feed-items-work-config',
    config: rssFeedItemsWorkConfig,
    label: 'Rss feed items',
    maxValues: rssFeedItemsWorkMaxValues,
    descriptions: {
      feed_inspected_row_cap: 'Maximum delivery rows inspected per RSS feed page.',
      feed_alias_key_cap:
        'Maximum keys in each followed topic and alias batch before the RSS feed switches to publication order.',
      semantic_rss_item_candidate_limit:
        'Maximum eligible RSS feed item candidates ranked by an unscoped semantic search.',
      semantic_rss_item_max_scan_tuples:
        'Approximate graph traversal limit per HNSW index scan for unscoped semantic RSS search.',
      category_backfill_batch_size: 'Category backfill batch size for rss feed items processing.',
      backfill_invalidation_chunk_size:
        'Backfill invalidation chunk size for rss feed items processing.',
      category_invalidation_chunk_size:
        'Category invalidation chunk size for rss feed items processing.',
      category_snapshot_reconciliation_batch_size:
        'Category snapshot reconciliation batch size for rss feed items processing.',
      category_clear_batch_size: 'Category clear batch size for rss feed items processing.',
      sql_batch_size: 'Sql batch size for rss feed items processing.',
      category_sql_batch_size: 'Category sql batch size for rss feed items processing.',
      enqueue_batch_size: 'Enqueue batch size for rss feed items processing.',
      story_category_change_batch_size:
        'Story category change batch size for rss feed items processing.',
    },
  }),
  'rss-feed-item-ingestion-config': defineBoundedWorkNamespace({
    namespace: 'rss-feed-item-ingestion-config',
    config: rssFeedItemIngestionConfig,
    label: 'RSS feed item ingestion',
    maxValues: rssFeedItemIngestionMaxValues,
    descriptions: {
      fetch_max_items: 'Maximum valid items admitted from a feed fetch.',
      item_max_categories: 'Maximum distinct categories admitted for one RSS feed item.',
      item_content_max_bytes:
        'Largest content field saved for one RSS feed item, in bytes. A larger field is dropped and the item keeps its other text.',
      item_description_max_characters:
        'Longest plain-text description saved for one RSS feed item, in characters.',
      podcast_chapters_max_count: 'Maximum podcast chapters returned for one item.',
    },
  }),
  'rss-feeds-work-config': defineBoundedWorkNamespace({
    namespace: 'rss-feeds-work-config',
    config: rssFeedsWorkConfig,
    label: 'Rss feeds',
    maxValues: rssFeedsWorkMaxValues,
    descriptions: {
      category_sql_batch_size: 'Category sql batch size for rss feeds processing.',
      podcast_max_categories: 'Maximum distinct podcast categories extracted for one feed.',
      category_backfill_batch_size: 'Category backfill batch size for rss feeds processing.',
      topic_alias_category_mapping_reconciliation_batch_size:
        'Topic alias category mapping reconciliation batch size for rss feeds processing.',
    },
  }),
  'notifications-work-config': defineBoundedWorkNamespace({
    namespace: 'notifications-work-config',
    config: notificationsWorkConfig,
    label: 'Notifications',
    maxValues: notificationsWorkMaxValues,
    minValues: notificationsWorkMinValues,
    descriptions: {
      community_digest_windows_per_run:
        'Maximum weekly catch-up windows enqueued per scheduler run.',
      community_digest_recipient_batch_size:
        'Community digest recipient batch size for notifications processing.',
      reconcile_batch_size: 'Reconcile batch size for notifications processing.',
      reconcile_recipient_page_size:
        'Recipients one post or RSS feed item notification reconcile job handles before it continues.',
      content_visibility_page_size:
        'Maximum notification targets one content or subscription visibility page examines.',
      push_intent_recovery_page_size: 'Page size for durable notification push intent recovery.',
      post_proof_expiry_page_size:
        'Maximum unanswered post proof requests examined per expiry page.',
      mark_all_read_page_size:
        'Maximum unread notifications marked by one request or continuation job.',
      mod_internal_participant_read_limit:
        'Maximum conversation participants notified for one internal moderation message.',
      unread_poll_interval_seconds:
        'Seconds between unread inbox checks in a visible browser tab without push.',
      unread_count_cap:
        'Largest exact unread notification count; a larger backlog is reported as this value with unread_count_capped set. At least the unread summary page size, so a capped count always has rows past the page.',
    },
  }),
  'bookmarks-work-config': defineBoundedWorkNamespace({
    namespace: 'bookmarks-work-config',
    config: bookmarksWorkConfig,
    label: 'Bookmarks',
    maxValues: bookmarksWorkMaxValues,
    descriptions: {
      bloom_batch_size: 'Bloom batch size for bookmarks processing.',
      bloom_lookup_batch_size: 'Bloom lookup batch size for bookmarks processing.',
      set_bookmark_max_targets: 'Maximum targets admitted by one MCP or REST bookmark batch.',
      inline_read_batch_size:
        'Most read marks the inline news view saves in one request, never above the bookmark batch maximum.',
      inline_read_batch_delay_ms:
        'Milliseconds the inline news view collects read marks before saving a batch that is not full.',
    },
  }),
  'mcp-tools-work-config': defineBoundedWorkNamespace({
    namespace: 'mcp-tools-work-config',
    config: mcpToolsWorkConfig,
    label: 'MCP audit messages',
    maxValues: mcpToolsWorkMaxValues,
    descriptions: {
      max_audited_messages: 'Maximum JSON-RPC messages admitted on an audited MCP surface.',
    },
  }),
  'search-params-config': defineBoundedWorkNamespace({
    namespace: 'search-params-config',
    config: searchParamsConfig,
    label: 'Search inputs',
    maxValues: searchParamsMaxValues,
    descriptions: {
      max_topic_search_terms: 'Maximum raw topic identifiers accepted by one search request.',
      max_name_words: 'Maximum words in a topic, source, community or public list name search.',
    },
  }),
  'dispute-annotations-config': defineBoundedWorkNamespace({
    namespace: 'dispute-annotations-config',
    config: disputeAnnotationsConfig,
    label: 'Dispute annotations',
    maxValues: disputeAnnotationsMaxValues,
    descriptions: {
      max_batch_post_ids: 'Maximum post IDs accepted by one annotation lookup request.',
    },
  }),
}

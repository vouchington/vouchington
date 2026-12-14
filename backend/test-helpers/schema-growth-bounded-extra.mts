import { MODERATION_RETENTION_BOUNDED_TABLES } from './schema-growth-moderation-retention.mts'
import { FEDERATION_BOUNDED_TABLES } from './schema-growth-bounded-federation.mts'
import { MODERATION_BOUNDED_TABLES } from './schema-growth-bounded-moderation.mts'
import { TOPIC_MERGE_BOUNDED_TABLES } from './schema-growth-bounded-topic-merge.mts'
import { EXTRA_BOUNDED_TABLES_CONTINUED } from './schema-growth-bounded-extra-continued.mts'
import { VOTE_RETENTION_BOUNDED_TABLES } from './schema-vote-retention-policies.mts'

export const EXTRA_BOUNDED_TABLES = new Map<string, string>([
  [
    'retained_copyright_notice_identities',
    'A finite residual owner shares the case UUIDv7 id and is deleted by the same bounded case job after root deletion; daily admission recovers lost cleanup.',
  ],
  [
    'copyright_notice_party_identities',
    'Finite associations to one live case or its residual owner; the same bounded job removes them after the case root.',
  ],
  ['admin_import_batches', 'Completed batches retire after a bounded retention window.'],
  ['admin_import_rows', 'Child-first bounded import cleanup removes completed batch rows.'],
  ['user_rss_feed_import_batches', 'Completed batches retire after a bounded retention window.'],
  ['user_rss_feed_import_rows', 'Child-first bounded import cleanup removes completed batch rows.'],
  [
    'user_rss_feed_import_row_discoveries',
    'Child-first bounded import cleanup removes completed batch discoveries.',
  ],
  ['import_retention_cursors', 'One transactional cursor for each of two import families.'],
  [
    'active_user_data_request_claims',
    'At most one active request per subject and requester; terminal transitions release the claim.',
  ],
  [
    'user_data_request_attempt_retention_cursors',
    'One durable composite UUIDv7 scan position for safe export attempt pruning.',
  ],
  ...MODERATION_RETENTION_BOUNDED_TABLES,
  ...MODERATION_BOUNDED_TABLES,
  ...FEDERATION_BOUNDED_TABLES,
  ...TOPIC_MERGE_BOUNDED_TABLES,
  ['classifier_decision_batch_candidates', 'Old unreferenced snapshots retire in bounded cleanup.'],
  [
    'image_deletion_post_updates',
    'At most one runtime-bounded pending post page per unfinished image deletion; acknowledged admissions delete receipts, so cardinality tracks active work rather than retained deletion history.',
  ],
  [
    'post_moderation_attempts',
    'One attempt per live moderation version and source; parent deletion cascades it.',
  ],
  [
    'media_delivery_registry_changes',
    'A persisted raw UUIDv7 cursor removes only old superseded transitions; current, failed replay, and completed withheld transitions are retained.',
  ],
  [
    'media_delivery_change_retention_cursors',
    'A checked true primary key permits one delivery-transition sweep position.',
  ],
  [
    'gemini_embedding_2_embeddings',
    'Recomputable text vectors are removed by capped age-based deletion batches.',
  ],
  [
    'classifier_retention_cursors',
    'One persisted cyclic keyset cursor for each finite classifier record cleanup family.',
  ],
  [
    'classifier_run_identities',
    'Old prompt-version and deleted-subject cache identities retire through bounded cleanup.',
  ],
  [
    'community_activity_digest_cursors',
    'A checked singleton retains one sent-through boundary for all completed digest windows.',
  ],
  [
    'amazon_ses_bounce_events',
    'Raw bounce and complaint events are folded into durable per-address suppression rows; bounded retention deletes every old raw event.',
  ],
  [
    'user_moderation_email_sends',
    'Recurring summary deduplication needs only the current weekly key; bounded retention removes send keys after 30 days.',
  ],
  [
    'notification_email_retention_cleanup_cursors',
    'The finite cleanup-name enum bounds durable notification and email sweep positions to four rows.',
  ],
  ...VOTE_RETENTION_BOUNDED_TABLES,
  [
    'security_retention_cleanup_cursors',
    'The security_retention_sources enum is the primary key, so there is at most one durable cursor per fixed cleanup family.',
  ],
  [
    'url_hostname_cache_invalidation_work_items',
    'At most one current generation per live hostname; successful eviction deletes it, hostname deletion cascades it, and bounded cache-TTL pruning removes abandoned work.',
  ],
  [
    'copyright_notice_form_screening_executions',
    'One consolidated execution row per form intake (updated in place on completion, failure, or retry) that remains until the parent case is purged.',
  ],
  [
    'media_delivery_registry_projection_work_items',
    'One unfinished projection per delivery authority; terminal audit outcomes delete work, and explicit replay recreates it.',
  ],
  [
    'membership_renewal_price_increase_notification_work_items',
    'One latest notification snapshot per membership projection; ended projection work is deleted after 90 days by the bounded operational cleanup.',
  ],
  ['membership_entitlement_effects', 'Delivered effects delete after 30 days; pending remain.'],
  ['membership_google_play_acknowledgments', 'Terminal token rows delete after 90 days.'],
  ['membership_operational_cleanup_cursors', 'Three durable scan cursors.'],
  ['verified_identity_account_links', 'One live link per verified user, deleted on revocation.'],
  [
    'membership_operation_execution_work_items',
    'One row per unfinished provider operation; completion deletes work while durable refund and attempt ledgers remain.',
  ],
  [
    'oauth_authorization_exchange_attempts',
    'At most five immutable exchanges per bounded-lifetime authorization; retention cascades from the parent.',
  ],
  [
    'oauth_authorization_exchange_attempt_results',
    'Exactly one final result per bounded exchange attempt; parent retention cascades its history.',
  ],
  [
    'post_admission_attempts',
    'Numbered executions cascade with their admission reservation after the bounded replay retention window.',
  ],
  [
    'post_admission_attempt_results',
    'One immutable result per execution; cascades with bounded reservation retention.',
  ],
  [
    'retained_identity_cleanup_cursors',
    'One bounded cleanup cursor for each of seven concrete retained root identity families.',
  ],
  [
    'retained_image_placement_binding_cleanup_cursors',
    'A checked singleton bounds the independent placement binding sweep to one row.',
  ],
  [
    'retained_relation_identity_cleanup_cursors',
    'One bounded cleanup cursor for each metadata-declared elected relation family.',
  ],
  [
    'post_publication_community_identities',
    'Classifier run history can retain a community identity after live deletion; the generic retained-identity cleanup removes unreferenced rows in bounded pages.',
  ],
  [
    'media_delivery_repair_markers',
    'One coalesced marker per immutable delivery key; successful exact-token reconciliation deletes it, bounding cardinality to outstanding repair work.',
  ],
  [
    'oauth_access_tokens',
    'Access tokens expire after one hour and bounded data-retention batches delete expired rows.',
  ],
  [
    'oauth_authorization_codes',
    'Authorization codes expire after five minutes and bounded data-retention batches delete expired rows.',
  ],
  [
    'oauth_authorization_requests',
    'Authorization requests expire after ten minutes and bounded data-retention batches delete expired rows.',
  ],
  [
    'oauth_refresh_token_families',
    'Refresh-token families expire after thirty days and bounded data-retention batches delete each family and its cascading token members.',
  ],
  [
    'oauth_refresh_tokens',
    'Refresh tokens are bounded by their thirty-day family lifetime and cascade when bounded retention deletes the family.',
  ],
  [
    'membership_google_play_recovery_cursors',
    'One durable high-water mark per named Google Play recovery scan.',
  ],
  [
    'membership_microsoft_store_recovery_cursors',
    'One durable high-water mark per named Microsoft Store recovery scan.',
  ],
  [
    'membership_ineligible_purchase_reversal_refund_scan_cycles',
    'The reversal-case foreign-key primary key permits exactly one reusable verification-cycle row per reversal case, and bounded fiscal retention deletes it with its case.',
  ],
  [
    'story_post_related_url_projection_jobs',
    'One coalesced job per story post; terminal reconciliation deletes the job and cascades its receipts, bounding cardinality to the active projection backlog.',
  ],
  [
    'story_post_related_url_projection_receipts',
    'Receipts cannot outlive their cascade-deleted projection job, and a restarted generation deletes prior receipts, bounding cardinality to the active projection backlog and its current source snapshots.',
  ],
  [
    'story_post_related_url_projection_relation_mutations',
    'Mutation fences cannot outlive their cascade-deleted projection job, and restarted generations delete stale fences in bounded pages, bounding cardinality to active projection work and its post-capture relation confirmations.',
  ],
  [
    'user_topic_import_attempts',
    'Completed response replays and abandoned attempts expire after 48 hours, and bounded cleanup deletes both classes, bounding cardinality to recent topic-import traffic.',
  ],
  ...EXTRA_BOUNDED_TABLES_CONTINUED,
])

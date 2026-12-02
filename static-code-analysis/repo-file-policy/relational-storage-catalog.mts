import type {
  GeneratedFkAlias,
  GeneratedSelfRootAlias,
  RelationalStorageCatalog,
} from 'vouchington-tooling/relational-storage'

import {
  ALLOWED_AUDIT_SNAPSHOT_ID,
  ALLOWED_TOKEN_CURSOR_PROTOCOL_ID,
} from './relational-storage-reviewed-ids.mts'

// Every exception is an exact table.column from the committed PostgreSQL schema snapshot.
// Remove an entry once its column no longer needs the exception. New entries require plan review.
// JSON documents are allowed. This list records reviewed opaque provider, protocol, and replay
// payloads. Structured documents and change history stay JSON too. An entity id inside any of
// them is a foreign-key column; the rest of the document stays JSON.
const ALLOWED_OPAQUE_JSON = new Set([
  'agent_moderations.results',
  'apple_accounts.apple_user_data',
  'classifier_runs.configuration_json',
  'communities.lingua_rs_results',
  'community_prompt_classifier_results.raw_response',
  'crawls.lingua_rs_results',
  'crawls.meta_tags',
  'crawls.request_headers',
  'crawls.response_headers',
  'facebook_accounts.facebook_user_data',
  'github_accounts.github_user_data',
  'google_accounts.google_user_data',
  'images.openai_omni_moderation_results',
  'images.data',
  'linkedin_accounts.linkedin_user_data',
  'microsoft_accounts.microsoft_user_data',
  'post_admission_reservations.response',
  'post_admission_attempt_results.failure',
  'posts.lingua_rs_results',
  'rss_feed_crawls.feed_data',
  'rss_feed_items.data',
  'rss_feed_items.lingua_rs_results',
  'amazon_ses_bounce_events.raw_message',
  'story_classifier_results.raw_response',
  'stripe_events.payload',
  'topic_classifier_results.raw_response',
  'topics.lingua_rs_results',
  'fediverse_instance_topics.nodeinfo_raw',
  'user_topic_import_attempts.response',
  'users.lingua_rs_results',
  'x_accounts.x_user_data',
])

// Tokens, traversal cursors, and a retained table's own primary identity are not foreign references.
const ALLOWED_NONRELATION_UUID = new Set([
  // Idempotency and replay keys survive expiration of the matching audit events.
  'membership_entitlement_effects.membership_change_id',
  'membership_refund_attributions.latest_change_id',
  'media_delivery_registry_projection_work_items.failed_change_id',
  // Durable keyset positions can outlive their scanned rows.
  'copyright_notice_operational_retention_cursors.cursor_record_id',
  'copyright_notice_operational_retention_cursors.sweep_upper_bound_record_id',
  'copyright_notice_operational_retention_cursors.cursor_child_id',
  'copyright_notice_operational_retention_cursors.cursor_edge_id',
  'copyright_notice_operational_retention_cursors.cursor_legal_child_id',
  'copyright_notice_operational_retention_cursors.cursor_blocker_child_id',
  // Deletion-stable post hash-change keyset position, not a source-row reference.
  'agent_moderation_retention_post_work_items.cursor_moderation_record_id',
  // AI usage keyset positions survive deletion of their source rows; the upper bound is a UUIDv7 time fence.
  'ai_usage_retention_cursors.cursor_id',
  'ai_usage_retention_cursors.sweep_upper_bound_id',
  // Frozen alias scan bounds and positions survive deletion of scanned items, feeds or identities.
  'topic_alias_category_mapping_reconciliations.cursor_item_id',
  'topic_alias_category_mapping_reconciliations.cursor_category_identity_id',
  'topic_alias_category_mapping_reconciliations.cursor_feed_id',
  'topic_alias_category_mapping_reconciliations.sweep_upper_bound_item_id',
  'topic_alias_category_mapping_reconciliations.sweep_upper_bound_feed_id',
  // Cleanup positions survive deletion of the scanned auth or subscription row.
  'auth_session_retention_cleanup_cursors.cursor_id',
  // History checkpoints may outlive deletion of their raw candidate rows.
  'history_retention_cursors.cursor_id',
  'history_retention_cursors.sweep_cutoff_id',
  // Classifier keyset positions are traversal values and survive deletion of scanned cache rows.
  'classifier_retention_cursors.cursor_id',
  'classifier_retention_cursors.cursor_child_id',
  'classifier_retention_cursors.cursor_classifier_id',
  'classifier_retention_cursors.cursor_prompt_version_id',
  // A retention cascade can hard-delete the prompt while its request remains open.
  'classifier_run_requests.cursor_community_prompt_id',
  'classifier_run_requests.sweep_upper_bound_community_prompt_id',
  'follower_distribution_deliveries.delivery_id',
  'membership_google_play_recovery_cursors.cursor_evidence_id',
  'membership_google_play_recovery_cursors.sweep_upper_bound_evidence_id',
  'membership_microsoft_store_recovery_cursors.cursor_source_id',
  'membership_microsoft_store_recovery_cursors.sweep_upper_bound_source_id',
  // Orphan-repair position survives deletion of the inspected user and grant.
  'membership_queued_grant_repair_cursors.cursor_id',
  'membership_queued_grant_repair_cursors.cursor_grant_id',
  // Deletion-stable keyset positions are values, not references to retained source rows.
  'moderation_media_reveal_cleanup_cursors.cursor_reveal_id',
  'moderation_queue_claim_cleanup_cursors.cursor_claim_id',
  'oauth_authorizations.exchange_claim_id',
  'oauth_authorization_exchange_attempts.exchange_claim_id',
  'oauth_authorizations.login_attempt_id',
  // Keyset position in deleted operational rows; the target may no longer exist.
  'payment_operational_cleanup_cursors.cursor_id',
  'follower_distributions.cursor_recipient_id',
  // A deleted operational row leaves its UUIDv7 keyset tie-breaker in the cursor.
  'operational_tombstone_retention_cursors.cursor_record_id',
  'boilerplate_removal_hostname_cursors.cursor_hostname_id',
  'retained_identity_cleanup_cursors.cursor_identity_id',
  'retained_image_placement_binding_cleanup_cursors.cursor_placement_id',
  // This is the retained binding's primary key, not a pointer to the deletable live placement.
  'retained_image_placement_bindings.placement_id',
  'retained_relation_identity_cleanup_cursors.cursor_relation_id',
  'retained_relation_identity_cleanup_cursors.cursor_subject_id',
  'story_post_related_url_projection_jobs.sweep_upper_bound_source_id',
  'user_data_request_attempts.processing_attempt_id',
  // Deletion-tolerant bounded merge positions; these coordinates never join target rows.
  'topic_merge_metric_users.cursor_review_post_id',
  'topic_merge_metric_users.cursor_topic_vote_id',
  'topic_merge_operations.cursor_object_id',
  'topic_merge_operations.cursor_row_id',
  'topic_merge_operations.cursor_subject_id',
  'topic_merge_parent_ancestors.cursor_object_id',
  'topic_merge_post_category_topic_vote_owners.cursor_vote_id',
  'topic_merge_rss_feed_item_category_topic_vote_owners.cursor_vote_id',
  'topic_merge_topic_category_topic_vote_owners.cursor_vote_id',
  'topic_merge_topic_faq_post_vote_owners.cursor_vote_id',
  'topic_merge_topic_faq_url_vote_owners.cursor_vote_id',
  'topic_merge_topic_guide_url_vote_owners.cursor_vote_id',
  'topic_merge_topic_landing_page_url_vote_owners.cursor_vote_id',
  'topic_merge_topic_publisher_type_topic_vote_owners.cursor_vote_id',
  'topic_merge_topic_related_post_vote_owners.cursor_vote_id',
  'topic_merge_topic_related_topic_vote_owners.cursor_vote_id',
  'topic_merge_topic_related_url_vote_owners.cursor_vote_id',
  'topic_merge_topic_term_of_service_url_vote_owners.cursor_vote_id',
  'topic_merge_user_category_topic_vote_owners.cursor_vote_id',
  'user_data_requests.processing_attempt_id',
  'user_deletion_requests.processing_attempt_id',
])

// Sole UUID primary keys without a generator are shared identities unless listed here. Retained
// roots, publication bridges that mint their own id, and the session JWT sid are their own identity.
// A shared primary key that points at its parent keeps that foreign key instead of joining this set.
const ALLOWED_OWN_PRIMARY_UUID = new Set([
  // The audit row references its key. The key can survive the partition drop while replay is pending.
  'membership_change_replay_keys.id',
  'oauth_grant_retention_anchors.id',
  'post_publication_community_identities.id',
  'retained_api_key_identities.id',
  // The finite notice owner survives root deletion while bounded party-link cleanup finishes.
  'retained_copyright_notice_identities.id',
  'retained_image_identities.id',
  'retained_membership_identities.id',
  'retained_post_identities.id',
  'retained_rss_feed_item_identities.id',
  'retained_topic_identities.id',
  'retained_user_identities.id',
  'user_sessions.id',
])

// The sole generated UUID alias combines three concrete target FKs and the exact one-target check.
// Match the whole COALESCE expression and num_nonnulls(...) = 1 body; a similar check is not enough.
const GENERATED_FK_ALIASES = new Map<string, GeneratedFkAlias>([
  [
    'curated_aside_items.entity_id',
    {
      expression: 'COALESCE(topic_id, rss_feed_id, community_id)',
      oneTargetCheck: 'num_nonnulls(topic_id, rss_feed_id, community_id) = 1',
      sourceColumns: ['topic_id', 'rss_feed_id', 'community_id'],
    },
  ],
])

const GENERATED_SELF_ROOT_ALIASES = new Map<string, GeneratedSelfRootAlias>([
  [
    'urls.canonical_root_id',
    {
      expression: 'CASE WHEN (canonical_url_id IS NULL) THEN id ELSE NULL::uuid END',
      primaryKeyColumn: 'id',
      selfReferenceColumn: 'canonical_url_id',
    },
  ],
])

const EXTRA_ENCODED_REFERENCE_COLUMNS = new Set(['copyright_notice_targets.placement_key'])

export const RELATIONAL_STORAGE_CATALOG: RelationalStorageCatalog = {
  allowedOpaqueJson: ALLOWED_OPAQUE_JSON,
  allowedNonrelationUuids: ALLOWED_NONRELATION_UUID,
  allowedOwnPrimaryUuids: ALLOWED_OWN_PRIMARY_UUID,
  allowedTokenCursorProtocolIds: ALLOWED_TOKEN_CURSOR_PROTOCOL_ID,
  allowedAuditSnapshotIds: ALLOWED_AUDIT_SNAPSHOT_ID,
  generatedFkAliases: GENERATED_FK_ALIASES,
  generatedSelfRootAliases: GENERATED_SELF_ROOT_ALIASES,
  extraEncodedReferenceColumns: EXTRA_ENCODED_REFERENCE_COLUMNS,
  extraKnownTypes: new Set(['halfvec']),
}

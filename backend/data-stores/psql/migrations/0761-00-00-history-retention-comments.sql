-- Record each verified history retention window and owner in the table comment.
-- https://github.com/vouchington/vouchington/issues/6904
COMMENT ON TABLE community_agent_prompt_revisions IS 'Append-only audit log of community agent prompt changes made by moderators.
Retention window: Newest 200 revisions per community by default (agent_prompt_history_retained_revisions_per_community, never below 200, at most 2000); older revisions are deleted whatever their age. Rows also cascade-delete with their community.
Retention owner: runDataRetentionCleanup, history cleanup (cleanupHistories), community_agent_prompt_revisions pass';
COMMENT ON TABLE community_post_review_changes IS 'Append-only audit history for community publication decisions and platform overrides.
Retention window: 72 calendar months. Only whole monthly partitions past that minimum retire, and never while an open legal preservation hold covers the post author account.
Retention owner: cleanupPartitions (monthly partition retirement), community publication review';
COMMENT ON TABLE copyright_dsa_statement_submission_attempts IS 'Append-only outcome ledger; the rows after the latest replay determine retry budget and dead-letter state.
Retention window: Deleted with its parent copyright case, 72 calendar months after the case latest legal activity (COPYRIGHT_CASE_RETENTION_MONTHS). An open case preservation hold, or an open legal preservation hold on a case party, blocks the purge.
Retention owner: Copyright case purge (runCopyrightCasePurgePage)';
COMMENT ON TABLE copyright_notice_action_attempts IS 'Numbered execution history across replay generations; terminal nonlatest rows expire under bounded operational retention while the durable work item remains.
Retention window: 180 days by default (copyright_action_attempt_days, at most 3650) after the attempt reached a terminal result, and only when a newer attempt exists for the same work item. The latest and non-terminal attempts stay.
Retention owner: runDataRetentionCleanup, copyright operational retention (sweepCopyrightOperationalRetention action_attempts)';
COMMENT ON TABLE copyright_notice_delivery_attempts IS 'Numbered transport executions across replay generations; terminal nonlatest rows expire under bounded operational retention while the durable work item remains.
Retention window: 180 days by default (copyright_delivery_attempt_days, at most 3650) after the attempt reached a terminal result, and only when a newer attempt exists for the same work item. The latest and non-terminal attempts stay.
Retention owner: runDataRetentionCleanup, copyright operational retention (sweepCopyrightOperationalRetention delivery_attempts)';
COMMENT ON TABLE copyright_notice_email_intake_reviews IS 'Append-only staff decision on an email intake: approval into a case, rejection, or closure as legal process with no reply. This row is the audit record of the decision. A moderator must review before an email can create or affect a copyright case.
Retention window: 72 calendar months. Only whole monthly partitions past that minimum retire, and never while an open legal preservation hold covers an account party to the case (claimant, submitter, repeat-infringer incident account, or post author of a target placement).
Retention owner: cleanupPartitions (monthly partition retirement), copyright history';
COMMENT ON TABLE copyright_notice_form_screening_attempts IS 'Monotonic screening executions; current authority and numbering come from the latest attempt, while older terminal attempts expire under bounded operational retention.
Retention window: 180 days by default (copyright_form_screening_attempt_days, at most 3650) after a non-pending attempt completed or failed, and only when a newer attempt exists for the same intake and no work item references it. The latest attempt stays.
Retention owner: runDataRetentionCleanup, copyright operational retention (sweepCopyrightOperationalRetention form_screening_attempts)';
COMMENT ON TABLE copyright_notice_lifecycle_changes IS 'Monthly append-only legal workflow audit trail; final results and activity clocks live on their owners.
Retention window: 72 calendar months. Only whole monthly partitions past that minimum retire, and never while an open legal preservation hold covers an account party to the case (claimant, submitter, repeat-infringer incident account, or post author of a target placement).
Retention owner: cleanupPartitions (monthly partition retirement), copyright history';
COMMENT ON TABLE dynamic_configuration_revisions IS 'Append-only audit log of dynamic configuration changes made by administrators.
Retention window: 12 calendar months, and only revisions beyond the newest 50 per configuration key (config_history_retained_revisions_per_key, never below 50, at most 500). Younger revisions and the newest 50 per key stay.
Retention owner: runDataRetentionCleanup, history cleanup (cleanupHistories), dynamic_configuration_revisions pass';
COMMENT ON TABLE fediverse_instance_integration_changes IS 'Append-only audit log of admin allowlist decisions for fediverse_instance topics. Current state is the latest row per topic_id.
Retention window: A change is deleted once a newer change for the same topic has existed for 12 calendar months. The latest change per topic never expires.
Retention owner: runDataRetentionCleanup, history cleanup (cleanupHistories), fediverse_instance_integration_changes pass';
COMMENT ON TABLE identity_verification_attempts IS 'Durable identity-verification payment-attempt and entitlement audit. Support grants are parent entitlements; each Checkout is an immutable child attempt.
Retention window: Kept while the owning account exists. After account deletion the row is pseudonymized to the deleted-user identity and deleted 84 calendar months after created_at (identity_attempt_retention_months, never below 84, at most 1200), and only once no child Checkout attempt references it as its grant entitlement.
Retention owner: runDataRetentionCleanup, legal record cleanup (cleanupLegalRecords); pseudonymizeIdentityVerificationAttempts at account deletion';
COMMENT ON TABLE media_delivery_registry_changes IS 'Append-only edge delivery audit transitions. Delivery progress is stored on the live registry record.
Retention window: Transitions older than 90 days by id, and a completed one only once it completed more than 90 days ago. Completed withheld transitions never expire here, and a transition is kept while its placement party has an open legal preservation hold or one released within 90 days.
Retention owner: runDataRetentionCleanup, media delivery change cleanup (cleanupOldMediaDeliveryChanges)';
COMMENT ON TABLE membership_refund_operation_attempts IS 'Append-only provider refund attempts; only a missing provider refund ID may be enriched after insertion.
Retention window: Deleted with its membership operation ledger once the operation is fiscally due: completed before the start of the UTC year seven years ago, with the fiscal and reversal checks of fn_membership_operation_fiscal_retention_due passing.
Retention owner: runDataRetentionCleanup, payment ledger cleanup (cleanupPaymentLedgers, membership_operation_ledger)';
COMMENT ON TABLE oauth_authorization_exchange_attempts IS 'Immutable numbered provider exchanges, retained with their authorization; deletion follows authorization retention.
Retention window: Deleted with its oauth_authorizations row once that authorization expires: 10 minutes after creation for authentication, 5 minutes (REAUTH_TTL_SECONDS) for other purposes.
Retention owner: runDataRetentionCleanup, expired OAuth authorization cleanup (cleanupExpiredOAuthAuthorizations)';
COMMENT ON TABLE oauth_authorization_server_events IS 'Durable OAuth consent and token revocation evidence. Ordinary mutation is rejected; bounded retention deletes after 12 months while the latest consent remains through the live grant and for 12 months after its end.
Retention window: 12 months. The latest consent_approved event of a grant stays while the grant is live and for 12 months after it ends. An open legal preservation hold on the account keeps its events.
Retention owner: runDataRetentionCleanup, security record cleanup (cleanupSecurityRecords, oauth_events)';
COMMENT ON TABLE oauth_native_session_token_mints IS 'Native-session MCP token issuance audit survives grant or session deletion, rejects ordinary mutation, and is retired after 12 months unless the account has an active preservation hold.
Retention window: 12 months, unless the account has an open legal preservation hold.
Retention owner: runDataRetentionCleanup, security record cleanup (cleanupSecurityRecords, oauth_native_mints)';
COMMENT ON TABLE post_admission_attempts IS 'Immutable claim history: one numbered row per acquired admission execution, retained with its replay reservation.
Retention window: Deleted by cascade with its post_admission_reservations row once retention_expires_at passes and no live claim remains: 48 hours from the reservation, or 48 hours 5 minutes after commit for a committed replay.
Retention owner: runDataRetentionCleanup, contribution admission cleanup (cleanupExpiredContributionAdmissions)';
COMMENT ON TABLE post_clearance_changes IS 'Append-only audit log of post clearance transitions.
Retention window: 72 calendar months. Only whole monthly partitions past that minimum retire, and never while an open legal preservation hold covers the post author account.
Retention owner: cleanupPartitions (monthly partition retirement), moderation clearance';
COMMENT ON TABLE post_moderation_attempts IS 'One open automated attempt per version and source. GlideMQ owns retries, leases, and provider backoff.
Retention window: Deleted by cascade with its post_moderation_versions row. A superseded version is deleted 90 days by default (post_moderation_retention_days, never below 90) after it is superseded. The current version stays while its post exists.
Retention owner: runDataRetentionCleanup, post moderation ledger cleanup (cleanupModerationEmbeddingFamilies)';
COMMENT ON TABLE post_revisions IS 'Append-only revision log for posts. Stores per-field before/after diffs.
Retention window: 72 calendar months. Only whole monthly partitions past that minimum retire.
Retention owner: cleanupPartitions (monthly partition retirement), post revisions';
COMMENT ON TABLE rss_feed_setting_changes IS 'Append-only feed setting decisions; current values are the latest row per feed and change type.
Retention window: A change is deleted once a newer change for the same feed and change type is 90 days old. The latest change per feed and change type never expires.
Retention owner: runDataRetentionCleanup, history cleanup (cleanupHistories), rss_feed_setting_changes pass';
COMMENT ON TABLE topic_revisions IS 'Append-only revision log for topics. Stores per-field before/after diffs.
Retention window: 12 calendar months. Only whole monthly partitions past that minimum retire.
Retention owner: cleanupPartitions (monthly partition retirement), topic revisions';
COMMENT ON TABLE user_data_request_attempts IS 'Durable ledger of deterministic S3 object keys that an export worker may still upload.
Retention window: 30 days after the owning request completed or failed, once the request has no export artifact and 7 days after the attempt last held an upload lease (the export bucket lifecycle). Range partitions retire only after the same 30-day minimum, when every request in the range is terminal.
Retention owner: runDataRetentionCleanup, account data request retention (cleanupExpiredUserDataRequestAttempts); operator partition retirement (operatorPartitionDrop)';
COMMENT ON TABLE user_topic_import_attempts IS 'Bounded actor-owned exact response replays for topic-import batches; completed and abandoned attempts expire after 48 hours.
Retention window: Completed replays and abandoned pending attempts expire 48 hours after the attempt was last written (retention_expires_at).
Retention owner: runDataRetentionCleanup, topic import attempt cleanup (cleanupExpiredTopicImportAttempts)';

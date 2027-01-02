export const RETENTION_BOUNDED_TABLES = new Map<string, string>([
  [
    'eval_case_repair_cursors',
    'A checked singleton stores the last scanned source repair boundary.',
  ],
  ...[
    'moderation_report_judgement_runs',
    'moderation_appeal_resolution_runs',
    'review_dispute_resolution_runs',
  ].map((table): [string, string] => [
    table,
    'Parent-keyed AI rerun outcomes retire through the configured bounded daily retention walk; queue cleanup does not own their lifecycle.',
  ]),
  [
    'copyright_notice_appeal_recommendations',
    'Payloadless AI admissions retire through the configured daily copyright_ai_run_days walk; payload-bearing recommendations remain until case purge. Admission needs a partial unique index on the subject, which a partition key would forbid.',
  ],
  [
    'copyright_notice_submission_guidance',
    'Payloadless AI admissions retire through the configured daily copyright_ai_run_days walk; payload-bearing guidance remains until case purge. Admission needs a partial unique index on the subject, which a partition key would forbid.',
  ],
  [
    'copyright_notice_email_intake_recommendation_identities',
    'Payloadless AI admissions retire in the daily copyright_ai_run_days walk, unreviewed ciphertext on linked intakes clears in place after that window, reviewed standalone outputs clear at six-year receipt retirement, and case-linked rows purge with the case. Admission needs a partial unique index on the subject, which a partition key would forbid.',
  ],
  [
    'copyright_notice_operational_retention_cursors',
    'The finite copyright operational-retention family enum permits one durable keyset cursor per family.',
  ],
  [
    'stripe_event_processing_work_items',
    'Unfinished Stripe processing state remains while terminal work older than 30 days is deleted by bounded UUIDv7 keyset cleanup; stripe_events retain deduplication until their own fiscal retention.',
  ],
  [
    'stripe_events',
    'Bounded UUIDv7 keyset cleanup deletes each event once its UTC fiscal year is eight years past and no processing work item references it; a persisted cursor passes over unfinished events.',
  ],
  [
    'membership_refunds',
    'Deleted with their operation by the bounded fiscal-retention cleanup, after its refund attempts and before the operation row.',
  ],
  [
    'membership_changes',
    'A bounded sweep retires audit history seven years after the end of its calendar year, after provider work finishes and outside active preservation holds.',
  ],
  [
    'membership_refund_attributions',
    'A bounded sweep retires attributions for released bindings once the seven-year fiscal window elapses after release, the audit row expires, and no open operation or account legal preservation hold remains.',
  ],
  [
    'membership_lineage_bindings',
    'A bounded sweep deletes released bindings after final account purge, seven completed UTC calendar years following release, and retirement of all dependent rows.',
  ],
  [
    'membership_purchase_intent_resume_keys',
    'Only rate-limited starts during the launch window can add keys. Intent deletion cascades to all its keys.',
  ],
  [
    'membership_purchase_intents',
    'Live subscription and native launch replays remain; unlaunched, failed, ownerless, or provider-expired intents with expiry over 30 days ago and no verification reference are deleted by bounded UUIDv7 keyset cleanup.',
  ],
  [
    'membership_operations',
    'Bounded keyset cleanup deletes every completed operation, with its children first, once its UTC fiscal year is eight years past and no live case or work needs it.',
  ],
  [
    'membership_automatic_refund_receipts',
    'Deleted with their operation by the bounded fiscal-retention cleanup before the operation row.',
  ],
  [
    'membership_ineligible_purchase_reversal_case_operations',
    'Deleted with their operation by the bounded fiscal-retention cleanup before the operation row.',
  ],
  [
    'membership_administrator_refund_operation_requests',
    'Deleted with their operation by the bounded fiscal-retention cleanup before the operation row.',
  ],
  [
    'membership_ineligible_purchase_reversal_cases',
    'Bounded keyset cleanup deletes a closed case, with its scans and observations first, once its UTC collision year is eight years past and no reversal or collision operation remains.',
  ],
  [
    'membership_ineligible_purchase_reversal_refund_scans',
    'Deleted with their case by the bounded fiscal-retention cleanup before the case row.',
  ],
  [
    'membership_ineligible_purchase_reversal_refund_observations',
    'Deleted with their scan by the bounded fiscal-retention cleanup before the scan row.',
  ],
  [
    'membership_refund_operation_attempts',
    'Deleted with their operation by the bounded fiscal-retention cleanup before the operation row.',
  ],
  [
    'membership_refund_operation_attempt_metadata_scans',
    'Deleted with their attempt by the bounded fiscal-retention cleanup before the attempt row.',
  ],
  [
    'payment_operational_cleanup_cursors',
    'One persisted keyset position per payment operational cleanup stream.',
  ],
  [
    'email_address_login_tokens',
    'Bounded cleanup deletes login and verification tokens older than one day.',
  ],
  ['phone_number_login_tokens', 'Bounded cleanup deletes SMS login tokens older than one day.'],
  [
    'authentication_challenges',
    'Using a challenge deletes it; bounded cleanup deletes unused ones older than one day.',
  ],
  [
    'auth_session_retention_cleanup_cursors',
    'A finite cleanup-name primary key permits one durable cursor per retention family.',
  ],
  [
    'history_retention_cursors',
    'The finite cleanup-name enum primary key permits one durable cursor per history family.',
  ],
  [
    'copyright_trusted_flagger_changes',
    'A persisted raw UUIDv7 cursor removes superseded status transitions past the configured retention window (default 1095 days, floor 366 days); each designation retains its latest transition and chains of legally held accounts.',
  ],
  [
    'dynamic_configuration_revisions',
    'One row per administrator edit to a namespace in the code-defined dynamic config registry. History cleanup deletes revisions older than 12 calendar months once each key has config_history_retained_revisions_per_key newer revisions (default 50, at most 500); reads take one key through the (configuration_key, id DESC) index.',
  ],
  ['user_sessions', 'Bounded cleanup deletes expired sessions after the audit retention window.'],
  [
    'user_agent_string_cleanup_candidates',
    'One candidate per lookup row is retired by the bounded age-gated orphan check; a later session or ballot release recreates it, so cardinality follows recent lookup traffic and pending cleanup work.',
  ],
  [
    'web_push_subscriptions',
    'Bounded cleanup deletes aged subscription tombstones after push receipts expire.',
  ],
  [
    'notification_push_intents',
    'Pending intents older than 30 days and terminal intents older than 90 days are deleted by capped daily retention sweeps.',
  ],
  [
    'notification_push_intent_subscription_receipts',
    'Endpoint receipts cascade when their bounded-lifetime push intent is deleted.',
  ],
  [
    'notification_push_intent_retention_cursors',
    'A checked singleton tracks the bounded pending-intent sweep.',
  ],
  [
    'media_transcript_paid_attempts',
    'Paid transcription attempts retire after 24 hours through bounded media upload recovery deletes.',
  ],
])

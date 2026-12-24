import { boolean, component, nullOr, object, text } from './community-moderation-output-parts.mts'

export const moderatorAction = () =>
  object({
    id: text,
    community_id: nullOr(text),
    moderation_transparency_community_id: nullOr(text),
    actor_user_id: nullOr(text),
    action_type: text,
    post_id: nullOr(text),
    target_user_id: nullOr(text),
    report_id: nullOr(text),
    review_dispute_id: nullOr(text),
    community_application_id: nullOr(text),
    moderation_appeal_id: nullOr(text),
    topic_claim_id: nullOr(text),
    report_integrity_flag_id: nullOr(text),
    report_abuse_penalty_id: nullOr(text),
    agent_moderation_id: nullOr(text),
    oauth_client_id: nullOr(text),
    user_moderator_note_id: nullOr(text),
    hostname_crawler_configuration_id: nullOr(text),
    topic_id: nullOr(text),
    operation_request_action_id: nullOr(text),
    queue_name: nullOr(text),
    scheduled_job_key: nullOr(text),
    backfill_key: nullOr(text),
    rss_category_text: nullOr(text),
    admin_import_batch_id: nullOr(text),
    reason: nullOr(text),
    metadata: component('Record_string_unknown'),
    created_at: text,
  })

export const modlogPost = () =>
  object({
    id: text,
    post_type: text,
    state: {
      enum: ['available', 'deleted', 'unavailable'],
      description: 'Whether the title can be shown, not whether the post is published.',
    },
    title: nullOr(text),
    declared_language: nullOr(text),
    lingua_rs_detected_language: nullOr(text),
    can_open: boolean,
    slug: nullOr(text),
    root_post_id: nullOr(text),
    root_post_type: nullOr(text),
    root_slug: nullOr(text),
    reinstate_source_key: {
      ...nullOr(text),
      description: 'Null means Reinstate is not available for the post.',
    },
  })

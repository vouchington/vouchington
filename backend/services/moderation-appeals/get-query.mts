import sql from 'sql-template-strings'

const APPEAL_TARGET_CONTEXT = sql`
  CASE
    WHEN uw.id IS NOT NULL THEN jsonb_build_object(
      'type', 'warning',
      'id', uw.id,
      'public_message', uw.public_message,
      'created_at', uw.created_at,
      'community', CASE WHEN wc.id IS NULL THEN NULL ELSE jsonb_build_object('id', wc.id, 'name', wc.name) END
    )
    WHEN cb.id IS NOT NULL AND bc.id IS NOT NULL THEN jsonb_build_object(
      'type', 'community_ban',
      'id', cb.id,
      'reason', cb.reason,
      'expires_at', cb.expires_at,
      'created_at', cb.created_at,
      'community', jsonb_build_object('id', bc.id, 'name', bc.name)
    )
    WHEN us.id IS NOT NULL THEN jsonb_build_object(
      'type', 'suspension',
      'id', us.id,
      'reason', us.reason,
      'created_at', us.created_at
    )
    WHEN p.id IS NOT NULL AND ma.post_removal_kind IS NOT NULL THEN jsonb_build_object(
      'type', 'post_removal',
      'id', p.id,
      'kind', ma.post_removal_kind,
      'title', p.title,
      'declared_language', p.declared_language,
      'lingua_rs_detected_language', p.lingua_rs_detected_language,
      'decided_at', ma.original_decided_at,
      'public_reason', ma.original_decision_reason,
      'community', CASE WHEN pc.id IS NULL THEN NULL ELSE jsonb_build_object('id', pc.id, 'name', pc.name) END
    )
    ELSE NULL
  END AS target_context
`

export const APPEAL_SELECT = sql`
  ma.id, ma.case_id, ma.appellant_user_id, ma.user_warning_id, ma.community_ban_id, ma.post_id, ma.user_suspension_id, ma.community_id, ma.post_removal_kind,
  ma.appeal_reason,
  CASE
    WHEN ma.resolved_at IS NULL THEN 'pending'
    WHEN ma.resolution_action = 'deny' THEN 'dismissed'
    ELSE 'resolved'
  END AS status,
  ma.recommended_action, ma.ai_public_response, ma.ai_internal_response,
  ma.model, ma.ai_drafted_at, ma.ai_draft_run_id,
  ma.ai_draft_requested_run_id,
  requested_run.status AS ai_draft_requested_run_status,
  ma.public_response, ma.internal_notes, ma.drafted_at, ma.edited_at, ma.edited_by_id,
  ma.approved_at, ma.approved_by_id, ma.sent_at, ma.resolved_at, ma.resolved_by_id,
  ma.resolution_action, ma.lifecycle_revision_token AS latest_lifecycle_change_id, ma.updated_at,
  uuid_extract_timestamp(ma.id) AS created_at,
  p.is_anonymous AS post_is_anonymous,
  uw.is_from_report AS warning_from_report,
`.append(APPEAL_TARGET_CONTEXT).append(sql`,
  jsonb_build_object(
    'appellant', jsonb_build_object(
      'id', ma.appellant_user_id,
      'username', appellant.username,
      'verified_display_name', appellant.verified_display_name,
      'profile_image_id', appellant.profile_image_id,
      'is_deleted', appellant.id IS NULL
    ),
    'original_decision', jsonb_build_object(
      'internal_reason', CASE WHEN ma.post_removal_kind = 'platform' THEN NULL ELSE ma.original_decision_reason END,
      'actor', CASE
        WHEN decision_actor_ref.id IS NULL THEN NULL
        ELSE jsonb_build_object(
          'id', decision_actor_ref.id,
          'username', decision_actor.username,
          'verified_display_name', decision_actor.verified_display_name,
          'profile_image_id', decision_actor.profile_image_id,
          'is_deleted', decision_actor.id IS NULL
        )
      END
    )
  ) AS staff_context
`)

const APPEAL_TARGET_JOINS = sql`
  LEFT JOIN user_warnings uw ON uw.id = ma.user_warning_id
  LEFT JOIN communities wc ON wc.id = uw.community_id
  LEFT JOIN community_bans cb ON cb.id = ma.community_ban_id
  LEFT JOIN communities bc ON bc.id = cb.community_id
  LEFT JOIN user_suspensions us ON us.id = ma.user_suspension_id
  LEFT JOIN posts p ON p.id = ma.post_id
  LEFT JOIN communities pc ON pc.id = ma.community_id
`

export const APPEAL_JOINS = sql`
  LEFT JOIN view_users_public appellant ON appellant.id = ma.appellant_user_id
  LEFT JOIN moderation_appeal_resolution_runs requested_run
    ON requested_run.id = ma.ai_draft_requested_run_id
`.append(APPEAL_TARGET_JOINS).append(sql`
  LEFT JOIN retained_user_identities decision_actor_ref ON decision_actor_ref.id = ma.original_decided_by_id
  LEFT JOIN view_users_public decision_actor ON decision_actor.id = decision_actor_ref.id
`)

/**
 * List rows are summaries. Drafts, unsent responses, internal notes, the appeal reason and the
 * original decision load from the detail read when a row is opened. A response is public only once
 * sent. The target context is the public description of the decision being appealed.
 */
export const APPEAL_SUMMARY_SELECT = sql`
  ma.id, ma.appellant_user_id, ma.user_warning_id, ma.community_ban_id, ma.post_id, ma.user_suspension_id, ma.community_id, ma.post_removal_kind,
  CASE
    WHEN ma.resolved_at IS NULL THEN 'pending'
    WHEN ma.resolution_action = 'deny' THEN 'dismissed'
    ELSE 'resolved'
  END AS status,
  ma.recommended_action,
  CASE WHEN ma.sent_at IS NOT NULL THEN ma.public_response END AS public_response,
  (ma.ai_drafted_at IS NOT NULL) AS has_ai_draft,
  (ma.public_response IS NOT NULL) AS has_draft,
  ma.approved_at, ma.sent_at, ma.resolved_at, ma.resolution_action, ma.updated_at,
  uuid_extract_timestamp(ma.id) AS created_at,
  p.is_anonymous AS post_is_anonymous,
  uw.is_from_report AS warning_from_report,
  jsonb_build_object(
    'id', ma.appellant_user_id,
    'username', appellant.username,
    'verified_display_name', appellant.verified_display_name,
    'profile_image_id', appellant.profile_image_id,
    'is_deleted', appellant.id IS NULL
  ) AS appellant,
`.append(APPEAL_TARGET_CONTEXT)

export const APPEAL_SUMMARY_JOINS = sql`
  LEFT JOIN view_users_public appellant ON appellant.id = ma.appellant_user_id
`.append(APPEAL_TARGET_JOINS)

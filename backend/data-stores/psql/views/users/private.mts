import sql from 'sql-template-strings'
import { verifiedDisplayNameSql } from '../../verified-display-name-sql.mts'

// Keep cache metadata out of SELECT * consumers without joining paid memberships twice.
export function privateUserProjection(includeDeadline: boolean) {
  const deadline = includeDeadline
    ? sql`, FLOOR(EXTRACT(EPOCH FROM paid_membership.entitlement_ends_at) * 1000)::double precision AS entitlement_ends_at_ms`
    : sql``
  // ast-grep-ignore: backend-no-stored-role-read -- loads the stored roles that a session is then filtered from
  return sql`
  SELECT
    'user' AS __entity_type,
    users.id,
    users.username,
    users.use_display_name_from,

    (
      SELECT jsonb_build_object(
        'id', fa.facebook_user_id,
        'name', fa.facebook_user_data->>'name',
        'email_address', fa.facebook_user_email_address
      )
      FROM facebook_accounts fa WHERE fa.user_id = users.id
    ) AS facebook_account,

    user_email_addresses.email_address,
    user_phone_numbers.phone_number,

    (
      SELECT COALESCE(ARRAY_AGG(user_role_types.slug), ARRAY[]::TEXT[])
      FROM user_roles
      LEFT JOIN user_role_types ON user_role_types.id = user_roles.role_type_id
      WHERE user_roles.user_id = users.id
    ) AS roles,

    users.individual_id,
    users.profile_image_id,
    (
      SELECT jsonb_build_object(
        'placement_id', placement.id,
        'placement_revision', placement.revision,
        'image_id', surface.image_id
      )
      FROM image_surface_placements surface
      JOIN media_placements placement ON placement.id = surface.placement_id
      JOIN view_publicly_projected_image_placements public_delivery
        ON public_delivery.placement_id = placement.id
        AND public_delivery.placement_revision = placement.revision
        AND public_delivery.image_id = surface.image_id
      WHERE surface.surface_kind = 'user-profile-image'
        AND surface.user_id = users.id
        AND placement.retired_at IS NULL
      ORDER BY placement.id DESC
      LIMIT 1
    ) AS profile_image_placement,
    users.markdown,
    users.cards_visibility,
    users.rewards_program_statuses_visibility,
    users.spending_categories_visibility,
    users.follows_visibility,
    users.topic_follows_visibility,
    users.rss_feed_follows_visibility,
    users.community_memberships_visibility,
    users.followers_visibility,
    users.likes_visibility,
    users.default_post_broadcast,
    users.default_post_privacy,
    users.processing_restricted_at,
    users.should_receive_third_party_marketing,
    susp.suspended_at,
    susp.suspended_reason,
    susp.suspended_by_id,

    (
      SELECT jsonb_build_object(
        'id', aa.apple_user_id,
        'name', aa.apple_user_data->>'name',
        'email_address', aa.apple_user_email_address
      )
      FROM apple_accounts aa WHERE aa.user_id = users.id
    ) AS apple_account,

    (
      SELECT jsonb_build_object(
        'id', ga.google_user_id,
        'name', ga.google_user_data->>'name',
        'email_address', ga.google_user_email_address
      )
      FROM google_accounts ga WHERE ga.user_id = users.id
    ) AS google_account,

    (
      SELECT jsonb_build_object(
        'id', xa.x_user_id,
        'name', xa.x_user_data->>'name',
        'email_address', xa.x_user_email_address
      )
      FROM x_accounts xa WHERE xa.user_id = users.id
    ) AS x_account,

    (
      SELECT jsonb_build_object(
        'id', la.linkedin_user_id,
        'name', la.linkedin_user_data->>'name',
        'email_address', la.linkedin_user_email_address
      )
      FROM linkedin_accounts la WHERE la.user_id = users.id
    ) AS linkedin_account,

    (
      SELECT jsonb_build_object(
        'id', ma.microsoft_user_id,
        'name', ma.microsoft_user_data->>'name',
        'email_address', ma.microsoft_user_email_address
      )
      FROM microsoft_accounts ma WHERE ma.user_id = users.id
    ) AS microsoft_account,

    (
      SELECT jsonb_build_object(
        'id', gha.github_user_id,
        'name', gha.github_user_data->>'name',
        'email_address', gha.github_user_email_address
      )
      FROM github_accounts gha WHERE gha.user_id = users.id
    ) AS github_account,

    (SELECT e.account_type FROM view_embedded_users e WHERE e.id = users.id) AS account_type,

    paid_membership.plan AS membership_plan,

    users.verification_status,
    users.verification_provider,
    users.verification_completed_at,
    users.is_verified_badge_visible,
    users.public_verified_name_display,
    users.verified_first_name,
    users.verified_last_name_initial,
    users.verified_full_name,
    users.pending_verification_session_id,

    `
    .append(verifiedDisplayNameSql('users'))
    .append(sql` AS verified_display_name,
    users.country,
    users.ui_locale,
    users.lingua_rs_detected_language,
    users.direct_messages_audience,
    (SELECT p.created_at FROM report_abuse_penalties p
       WHERE p.user_id = users.id AND p.revoked_at IS NULL
       ORDER BY p.id LIMIT 1) AS bad_faith_reporter_at,
    users.is_engagement_emails_enabled,
    users.news_digest_frequency,
    users.is_moderation_emails_enabled,
    users.community_digest_frequency,
    users.moderation_email_cadence,
    users.moderation_email_days_of_week,
    users.moderation_email_time_of_day,
    users.moderation_email_timezone,
    users.is_fediverse_federation_enabled,

    (
      SELECT jsonb_build_object(
        'did', bla.bluesky_did,
        'handle', bla.handle
      )
      FROM bluesky_linked_accounts bla
      WHERE bla.user_id = users.id AND bla.disconnect_requested_at IS NULL
    ) AS bluesky_account`)
    .append(deadline).append(sql`
  FROM users
  LEFT JOIN user_email_addresses
    ON user_email_addresses.user_id = users.id
    AND user_email_addresses.is_primary = TRUE
  LEFT JOIN user_phone_numbers
    ON user_phone_numbers.user_id = users.id
    AND user_phone_numbers.is_primary = TRUE
  LEFT JOIN view_current_paid_memberships paid_membership
    ON paid_membership.user_id = users.id
  LEFT JOIN LATERAL (
    SELECT
      created_at AS suspended_at,
      reason AS suspended_reason,
      suspended_by_id
    FROM user_suspensions
    WHERE user_id = users.id
      AND lifted_at IS NULL
    ORDER BY id DESC
    LIMIT 1
  ) susp ON true
  WHERE users.deleted_at IS NULL;
`)
}

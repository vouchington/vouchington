import sql from 'sql-template-strings'

export function buildEmbeddedUsersViewSql() {
  // ast-grep-ignore: backend-no-stored-role-read -- loads a public staff or investor flag about the listed account
  return sql`
-- Lightweight embedded view for nesting in posts/topics JSON.
-- Uses CASE + scalar subqueries for display_account instead of 7 LEFT JOINs,
-- so the planner only evaluates one subquery per row (matching provider).
CREATE OR REPLACE VIEW view_embedded_users AS
  SELECT
    'user' AS __entity_type,
    users.id,
    users.username,
    users.use_display_name_from,

    CASE
      WHEN users.use_display_name_from = 'facebook' THEN (
        SELECT jsonb_build_object('name', fa.facebook_user_data->>'name')
        FROM facebook_accounts fa WHERE fa.user_id = users.id
      )
      WHEN users.use_display_name_from = 'apple' THEN (
        SELECT jsonb_build_object('name', aa.apple_user_data->>'name')
        FROM apple_accounts aa WHERE aa.user_id = users.id
      )
      WHEN users.use_display_name_from = 'google' THEN (
        SELECT jsonb_build_object('name', ga.google_user_data->>'name')
        FROM google_accounts ga WHERE ga.user_id = users.id
      )
      WHEN users.use_display_name_from = 'x' THEN (
        SELECT jsonb_build_object('name', xa.x_user_data->>'name')
        FROM x_accounts xa WHERE xa.user_id = users.id
      )
      WHEN users.use_display_name_from = 'linkedin' THEN (
        SELECT jsonb_build_object('name', la.linkedin_user_data->>'name')
        FROM linkedin_accounts la WHERE la.user_id = users.id
      )
      WHEN users.use_display_name_from = 'microsoft' THEN (
        SELECT jsonb_build_object('name', ma.microsoft_user_data->>'name')
        FROM microsoft_accounts ma WHERE ma.user_id = users.id
      )
      WHEN users.use_display_name_from = 'github' THEN (
        SELECT jsonb_build_object('name', gha.github_user_data->>'name')
        FROM github_accounts gha WHERE gha.user_id = users.id
      )
      ELSE NULL
    END AS display_account,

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
    ARRAY[]::text[] AS roles,

    CASE
      WHEN users.platform_account_kind = 'system' THEN
        CASE WHEN EXISTS (
          SELECT 1 FROM agents
          WHERE agents.system_user_id = users.id AND agents.deleted_at IS NULL
        ) THEN 'ai_agent' ELSE 'system' END
      WHEN users.platform_account_kind = 'official' OR EXISTS (
        SELECT 1 FROM user_roles
        JOIN user_role_types ON user_role_types.id = user_roles.role_type_id
        WHERE user_roles.user_id = users.id
          AND user_role_types.slug IN ('administrator', 'investor')
      ) THEN 'official'
      ELSE NULL
    END AS account_type
  FROM users
  WHERE users.deleted_at IS NULL
;

COMMENT ON VIEW view_embedded_users IS 'Compact public user references without private account fields.';
`
}

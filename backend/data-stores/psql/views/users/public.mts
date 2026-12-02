import sql from 'sql-template-strings'
import { verifiedDisplayNameSql } from '../../verified-display-name-sql.mts'

export function buildPublicUsersViewSql() {
  return sql`
-- Full public user view for direct user queries (e.g. getPublicUserByAny).
-- Adds markdown which is intentionally excluded from view_embedded_users to keep nested payloads lean.
-- Use view_embedded_users via scalar subquery when nesting inside other views.
CREATE OR REPLACE VIEW view_users_public AS
  SELECT
    e.*,
    u.markdown,
    CASE WHEN u.verification_status = 'verified' AND u.is_verified_badge_visible = TRUE THEN u.verification_status ELSE NULL END AS verification_status,
    CASE WHEN u.verification_status = 'verified' AND u.is_verified_badge_visible = TRUE THEN u.is_verified_badge_visible ELSE NULL END AS is_verified_badge_visible,
    CASE WHEN u.verification_status = 'verified' AND u.is_verified_badge_visible = TRUE THEN u.public_verified_name_display ELSE NULL END AS public_verified_name_display,
    `.append(verifiedDisplayNameSql('u')).append(sql` AS verified_display_name,
    u.lingua_rs_detected_language
  FROM view_embedded_users e
  JOIN users u ON u.id = e.id
;

COMMENT ON VIEW view_users_public IS 'Public user profile projection excluding private account and authentication fields.';
`)
}

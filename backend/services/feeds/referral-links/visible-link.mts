import sql, { type SQLStatement } from 'sql-template-strings'
import { childVisibilitySql } from '@services/user-referral-program-links'

/** Shared eligibility and projection for the recent walk, long owner histories and merged rows. */
export function visibleLink(): SQLStatement {
  return sql`
      SELECT urpl.id, urpl.user_id, urpl.referral_program_topic_id AS referral_program_id,
        urpl.label, t.name AS referral_program_name, t.slug AS referral_program_slug,
        u.url, vup.username, vup.account_type,
        vup.display_account->>'name' AS display_name, vup.profile_image_id
      FROM urls u
      JOIN url_hostnames candidate_hostname ON candidate_hostname.id = u.hostname_id
      JOIN topics t ON t.id = urpl.referral_program_topic_id
      JOIN referral_program_topics trp ON trp.topic_id = urpl.referral_program_topic_id
        AND trp.enabled_at IS NOT NULL
        AND trp.disabled_at IS NULL
      JOIN view_users_public vup ON vup.id = urpl.user_id
      WHERE u.id = urpl.url_id
        AND t.deleted_at IS NULL
        AND t.merged_into_topic_id IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM excluded_hostnames parent_hostname
          WHERE parent_hostname.id = candidate_hostname.id
             OR candidate_hostname.reversed_hostname LIKE parent_hostname.reversed_hostname || '.%'
        )
        AND NOT candidate_hostname.is_blocked
        AND NOT EXISTS (SELECT 1 FROM excluded_topics WHERE excluded_topics.topic_id = urpl.referral_program_topic_id)
        AND `
    .append(childVisibilitySql('urpl.parent_link_id', 'urpl.user_id'))
    .append(
      sql`
        AND urpl.id = (
          SELECT urpl2.id
          FROM user_referral_program_links urpl2
          WHERE urpl2.user_id = urpl.user_id
            AND urpl2.referral_program_topic_id = urpl.referral_program_topic_id
            AND urpl2.deleted_at IS NULL
            AND urpl2.deactivated_at IS NULL
            AND urpl2.activated_at IS NOT NULL
            AND `,
    )
    .append(childVisibilitySql('urpl2.parent_link_id', 'urpl2.user_id'))
    .append(
      sql`
          ORDER BY urpl2.activated_at DESC, urpl2.id DESC
          LIMIT 1
        )
        AND urpl.deleted_at IS NULL
        AND urpl.deactivated_at IS NULL
        AND urpl.activated_at IS NOT NULL
    `,
    )
}

import sql, { type SQLStatement } from 'sql-template-strings'
import { getPaginationLimit } from '@services/pagination'
import { childVisibilitySql } from '@services/user-referral-program-links'
import { buildCommunityListProxyMutedTopicsCTE, buildExcludedCTE } from '../sql-builders/index.mts'
import type { ReferralLinksFeedType } from './types.mts'

/** Walk descending IDs until the page and its eligible lookahead are full. */
export function buildReferralLinksFeedQuery(
  userId: string,
  feedType: ReferralLinksFeedType,
  pageSizeWithLookahead: number,
  cursorId?: string,
): SQLStatement {
  const excludedUsersCte = buildExcludedCTE(
    userId,
    {
      relationTable: 'relation__user__mute__user',
      idColumn: 'user_id',
      cteAlias: 'excluded_users',
    },
    ['relation__user__block__user'],
  )

  const excludedTopicsCte = sql`excluded_topics AS (
      SELECT object_id AS topic_id
      FROM relation__user__mute__topic
      WHERE subject_id = ${userId}
        AND deleted_at IS NULL
      UNION
      `
    .append(buildCommunityListProxyMutedTopicsCTE(userId))
    .append(sql`)`)

  // Resolve each excluded hostname once. Repeating the parent lookups for every link
  // dominates the page cost for viewers with many blocks and mutes.
  const query = sql``
    .append(excludedUsersCte)
    .append(sql`,
    `)
    .append(excludedTopicsCte)
    .append(
      sql`,
    excluded_hostnames AS MATERIALIZED (
      SELECT id, reversed_hostname FROM url_hostnames
      WHERE id = ANY(ARRAY(
        SELECT object_id FROM relation__user__block__url_hostname
        WHERE subject_id = ${userId} AND deleted_at IS NULL
        UNION ALL
        SELECT object_id FROM relation__user__mute__url_hostname
        WHERE subject_id = ${userId} AND deleted_at IS NULL
      ))
    ),
    owners AS (
      SELECT followed_user.object_id
      FROM relation__user__follow__user followed_user
      WHERE followed_user.subject_id = ${userId}
        AND followed_user.deleted_at IS NULL
        AND followed_user.object_id <> ${userId}
        AND NOT EXISTS (SELECT 1 FROM excluded_users WHERE excluded_users.user_id = followed_user.object_id)
      `,
    )

  if (feedType === 'mutual_follows') {
    query.append(sql`
        AND EXISTS (
          SELECT 1 FROM relation__user__follow__user reverse_follow
          WHERE reverse_follow.subject_id = followed_user.object_id
            AND reverse_follow.object_id = ${userId}
            AND reverse_follow.deleted_at IS NULL
        )
    `)
  }

  // Stream the newest IDs first. The limit counts every link, including unrelated
  // and inactive ones. A short page continues by owner below this disjoint range.
  const prefixSize = getPaginationLimit('referral_feed_scan_limit')
  query.append(sql`
    ),
    -- Keep the last inspected ID even if it fails eligibility. Only eligible
    -- rows count toward lookahead or leave this statement.
    recent_page AS (
      SELECT urpl.id AS inspected_id, urpl.position, visible.*
      FROM (
        SELECT id, user_id, label, referral_program_topic_id, url_id, parent_link_id,
          deleted_at, deactivated_at, activated_at,
          user_id IN (SELECT object_id FROM owners) AS followed,
          row_number() OVER (ORDER BY recent_link.id DESC) AS position
        FROM user_referral_program_links recent_link
        WHERE EXISTS (SELECT 1 FROM owners)`)
  if (cursorId) query.append(sql` AND recent_link.id < ${cursorId}`)
  query
    .append(sql`
        ORDER BY recent_link.id DESC
        LIMIT ${prefixSize}
      ) urpl
      LEFT JOIN LATERAL (`)
    .append(visibleLink())
    .append(sql`
        AND urpl.followed
        LIMIT 1
      ) visible ON TRUE
      WHERE (urpl.position = ${prefixSize} OR urpl.followed)
        AND (visible.id IS NOT NULL OR urpl.position = ${prefixSize})
      ORDER BY urpl.id DESC
      LIMIT ${pageSizeWithLookahead}
    ),
    boundary AS (
      SELECT inspected_id AS id
      FROM recent_page
      WHERE position = ${prefixSize}
        AND (SELECT count(id) FROM recent_page) < ${pageSizeWithLookahead}
    )
    SELECT id, user_id, referral_program_id, label, referral_program_name, referral_program_slug,
      url, username, account_type, display_name, profile_image_id
    FROM recent_page WHERE id IS NOT NULL
    UNION ALL
    (
      SELECT older.*
      FROM owners
      CROSS JOIN LATERAL (
        SELECT visible.*
        FROM user_referral_program_links urpl
        CROSS JOIN LATERAL (
        `)
    .append(visibleLink()).append(sql`
        LIMIT 1
        ) visible
        WHERE urpl.user_id = owners.object_id
          AND urpl.id < (SELECT id FROM boundary)
        ORDER BY urpl.id DESC
        LIMIT ${pageSizeWithLookahead}
      ) older
      -- A single index-only check avoids probing every follow on an empty tail.
      WHERE EXISTS (
        SELECT 1 FROM user_referral_program_links remaining
        WHERE remaining.user_id = ANY(ARRAY(SELECT object_id FROM owners))
          AND remaining.id < (SELECT id FROM boundary)
      )
      ORDER BY older.id DESC
      LIMIT ${pageSizeWithLookahead}
    )
    ORDER BY id DESC
    LIMIT ${pageSizeWithLookahead}
  `)

  return sql`WITH `.append(query)
}

function visibleLink(): SQLStatement {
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

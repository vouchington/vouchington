import sql, { type SQLStatement } from 'sql-template-strings'
import { getPaginationLimit } from '@services/pagination'
import { buildCommunityListProxyMutedTopicsCTE, buildExcludedCTE } from '../sql-builders/index.mts'
import { visibleLink } from './visible-link.mts'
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
        WHERE recent_link.is_program_enabled AND EXISTS (SELECT 1 FROM owners)`)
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
      SELECT visible.*
      FROM (
        SELECT older.*
        FROM owners
        -- Short histories fit in full. Defer their expensive joins until after
        -- the merge. Long histories must reject hidden links before the limit.
        CROSS JOIN LATERAL (
          SELECT count(*) > ${pageSizeWithLookahead} AS long_history
          FROM (
            SELECT 1 FROM user_referral_program_links probe
            WHERE probe.is_program_enabled AND probe.user_id = owners.object_id AND probe.id < (SELECT id FROM boundary)
            LIMIT ${pageSizeWithLookahead + 1}
          ) sample
        ) history
        CROSS JOIN LATERAL (
          SELECT id, user_id, referral_program_topic_id, label, url_id, parent_link_id,
            deleted_at, deactivated_at, activated_at
          FROM user_referral_program_links urpl
          WHERE urpl.is_program_enabled AND urpl.user_id = owners.object_id
            AND urpl.id < (SELECT id FROM boundary)
            AND (NOT history.long_history OR EXISTS (`)
    .append(visibleLink())
    .append(sql`
            ))
          ORDER BY urpl.id DESC
          LIMIT ${pageSizeWithLookahead}
        ) older
        -- A single index-only check avoids probing every follow on an empty tail.
        WHERE EXISTS (
          SELECT 1 FROM user_referral_program_links remaining
          WHERE remaining.is_program_enabled AND remaining.user_id = ANY(ARRAY(SELECT object_id FROM owners))
            AND remaining.id < (SELECT id FROM boundary)
        )
        ORDER BY older.id DESC
      ) urpl
      CROSS JOIN LATERAL (`)
    .append(visibleLink()).append(sql`
        LIMIT 1
      ) visible
      ORDER BY urpl.id DESC
      LIMIT ${pageSizeWithLookahead}
    )
    ORDER BY id DESC
    LIMIT ${pageSizeWithLookahead}
  `)

  return sql`WITH `.append(query)
}

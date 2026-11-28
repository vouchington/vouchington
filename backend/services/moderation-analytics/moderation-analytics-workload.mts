import { getMinUuidv7ForDate } from '@modules/utils/ids'
import { getReportingWindows } from '@services/reporting-daily-rollups/windows'
import { read } from '@data-stores/psql'
import { getCommunityId } from './moderation-analytics-scope.mts'
import {
  BAN_EVASION_SYSTEM_USERNAME,
  MODERATION_SYSTEM_USERNAME,
  RSS_FEED_AUTO_UPDATER_USERNAME,
} from '@services/users/constants'
import { MODERATION_ANALYTICS_ACTION_TYPES } from './moderation-action-types.mts'
import { getModerationAnalyticsWorkLimit } from './work-limits.mts'
import type { ModerationAnalyticsScope, ModeratorWorkloadMetrics } from './types.mts'

const EXCLUDED_USERNAMES = [
  MODERATION_SYSTEM_USERNAME,
  BAN_EVASION_SYSTEM_USERNAME,
  RSS_FEED_AUTO_UPDATER_USERNAME,
]

function workloadProjectionSql(limitParam: '$8' | '$9'): string {
  return `, actor_totals AS (
      SELECT actor_user_id, SUM(count)::INT AS total
      FROM facts
      GROUP BY actor_user_id
      ORDER BY total DESC, actor_user_id ASC
      LIMIT ${limitParam}
    ), selected AS (
      SELECT facts.* FROM facts JOIN actor_totals USING (actor_user_id)
    ), actor_counts AS (
      SELECT actor_user_id, json_object_agg(action_type, count ORDER BY action_type) AS counts
      FROM (
        SELECT actor_user_id, action_type, SUM(count)::INT AS count
        FROM selected GROUP BY actor_user_id, action_type
      ) counts
      GROUP BY actor_user_id
    ), weekly AS (
      SELECT actor_user_id, date_trunc('week', day)::DATE AS week, action_type,
        SUM(count)::INT AS count
      FROM selected GROUP BY actor_user_id, week, action_type
    ), weekly_json AS (
      SELECT actor_user_id,
        json_agg(json_build_object('date', week::TEXT, 'type', action_type, 'count', count)
          ORDER BY week ASC, action_type ASC) AS weekly_counts
      FROM weekly GROUP BY actor_user_id
    )
    SELECT COALESCE(json_agg(json_build_object(
      'actor_user_id', totals.actor_user_id,
      'total', totals.total,
      'counts', counts.counts,
      'weekly_counts', weekly.weekly_counts
    ) ORDER BY totals.total DESC, totals.actor_user_id ASC), '[]'::json) AS moderators
    FROM actor_totals totals
    JOIN actor_counts counts USING (actor_user_id)
    JOIN weekly_json weekly USING (actor_user_id)`
}

const COMMUNITY_WORKLOAD_SQL = `/* getModerationModeratorWorkload */
    WITH live_actions AS (
      SELECT ma.actor_user_id, ma.action_type, ma.created_at
      FROM moderator_actions ma
      WHERE ma.community_id = $1::uuid
        AND ma.id >= $2::uuid
        AND ma.id < $3::uuid
        AND ma.action_type = ANY($5::moderator_action_types[])
      UNION ALL
      SELECT ma.actor_user_id, ma.action_type, ma.created_at
      FROM moderator_actions ma
      WHERE ma.community_id = $1::uuid
        AND ma.id >= $4::uuid
        AND ma.action_type = ANY($5::moderator_action_types[])
    ), facts AS (
      SELECT ma.actor_user_id, ma.action_type::TEXT AS action_type,
        (ma.created_at AT TIME ZONE 'UTC')::DATE AS day,
        COUNT(*) AS count
      FROM live_actions ma
      JOIN users u ON u.id = ma.actor_user_id
      WHERE u.username IS NULL OR NOT (u.username = ANY($6::text[]))
      GROUP BY ma.actor_user_id, ma.action_type, day
      UNION ALL
      SELECT totals.actor_user_id, totals.action_type::TEXT, totals.day, totals.count
      FROM moderator_workload_daily_totals totals
      JOIN users u ON u.id = totals.actor_user_id
      WHERE totals.community_id = $1::uuid
        AND totals.day >= $7::date
        AND totals.day < $8::date
        AND totals.action_type = ANY($5::moderator_action_types[])
        AND (u.username IS NULL OR NOT (u.username = ANY($6::text[])))
    )${workloadProjectionSql('$9')}`

const GLOBAL_WORKLOAD_SQL = `/* getModerationModeratorWorkload */
    WITH live_actions AS (
      SELECT ma.actor_user_id, ma.action_type, ma.created_at
      FROM moderator_actions ma
      WHERE ma.id >= $1::uuid
        AND ma.id < $2::uuid
        AND ma.action_type = ANY($4::moderator_action_types[])
      UNION ALL
      SELECT ma.actor_user_id, ma.action_type, ma.created_at
      FROM moderator_actions ma
      WHERE ma.id >= $3::uuid
        AND ma.action_type = ANY($4::moderator_action_types[])
    ), facts AS (
      SELECT ma.actor_user_id, ma.action_type::TEXT AS action_type,
        (ma.created_at AT TIME ZONE 'UTC')::DATE AS day,
        COUNT(*) AS count
      FROM live_actions ma
      JOIN users u ON u.id = ma.actor_user_id
      WHERE u.username IS NULL OR NOT (u.username = ANY($5::text[]))
      GROUP BY ma.actor_user_id, ma.action_type, day
      UNION ALL
      SELECT totals.actor_user_id, totals.action_type::TEXT, totals.day, totals.count
      FROM moderator_workload_daily_totals totals
      JOIN users u ON u.id = totals.actor_user_id
      WHERE totals.community_id IS NULL
        AND totals.day >= $6::date
        AND totals.day < $7::date
        AND totals.action_type = ANY($4::moderator_action_types[])
        AND (u.username IS NULL OR NOT (u.username = ANY($5::text[])))
    )${workloadProjectionSql('$8')}`

export async function getModeratorWorkload(
  periodStart: Date,
  scope: ModerationAnalyticsScope,
  now = new Date(),
): Promise<ModeratorWorkloadMetrics> {
  const communityId = getCommunityId(scope)
  const windows = getReportingWindows(periodStart, now)
  const partialStart = getMinUuidv7ForDate(windows.firstPartial?.start ?? windows.today.start)
  const partialEnd = getMinUuidv7ForDate(windows.firstPartial?.end ?? windows.today.start)
  const todayStart = getMinUuidv7ForDate(windows.today.start)
  const sharedParams = [
    partialStart,
    partialEnd,
    todayStart,
    MODERATION_ANALYTICS_ACTION_TYPES,
    EXCLUDED_USERNAMES,
    windows.completed.start.toISOString().slice(0, 10),
    windows.completed.end.toISOString().slice(0, 10),
    getModerationAnalyticsWorkLimit('leaderboard_page_size'),
  ]
  const { rows } =
    communityId !== null
      ? await read(COMMUNITY_WORKLOAD_SQL, [communityId, ...sharedParams])
      : await read(GLOBAL_WORKLOAD_SQL, sharedParams)
  return {
    moderators: (rows[0]!.moderators as ModeratorWorkloadMetrics['moderators']) ?? [],
    users: {},
  }
}

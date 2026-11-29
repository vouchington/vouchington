import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { beginTransaction, write } from '@data-stores/psql'
import { MODERATION_ANALYTICS_RANGE_DAYS } from '@services/moderation-analytics/get-moderation-analytics'
import { getModeratorWorkload } from '@services/moderation-analytics/moderation-analytics-workload'
import { moderationAnalyticsWorkConfig } from '@services/moderation-analytics/work-limits'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import sql from 'sql-template-strings'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture, seedUser } from '../run-support.mts'
import { seedUuidAtTimestamp } from '../seed-data/common.mts'

const LEADERBOARD_SIZE = 10
const ACTORS = 60
const COMPLETED_DAYS = MODERATION_ANALYTICS_RANGE_DAYS['7d']
const OTHER_COMMUNITIES = 10
const PRE_WINDOW_ACTION_DAYS = 10
const LIVE_INSTANT = new Date('2024-05-22T08:00:00.000Z')
const NOW = new Date('2024-05-22T12:00:00.000Z')
const utcDay = (offsetDays: number) =>
  new Date(Date.UTC(NOW.getUTCFullYear(), NOW.getUTCMonth(), NOW.getUTCDate() + offsetDays))
const START = utcDay(-COMPLETED_DAYS)
const COMPLETED_START_DAY = START.toISOString().slice(0, 10)
const COMPLETED_LAST_DAY = utcDay(-1).toISOString().slice(0, 10)
const BEFORE_WINDOW_DAY = utcDay(-COMPLETED_DAYS - 1)
  .toISOString()
  .slice(0, 10)
const AT_COMPLETED_END_DAY = utcDay(0).toISOString().slice(0, 10)

export async function runModeratorWorkloadCapacity(): Promise<void> {
  const fixture = await seedModeratorWorkload()
  const restore = overrideDynamicConfigFieldsForTest(moderationAnalyticsWorkConfig, {
    leaderboard_page_size: LEADERBOARD_SIZE,
  })
  try {
    await write(`/* analyzeModeratorWorkloadCapacity */
      ANALYZE moderator_actions, moderator_workload_daily_totals, users`)
    const scenario = 'community-moderator-workload-leaderboard-at-cap'
    const queryName = 'getModerationModeratorWorkload'
    const { rows } = await write<{ rollups: number }>(`
      /* countModeratorWorkloadCorpus */
      SELECT count(*)::int AS rollups FROM moderator_workload_daily_totals
    `)
    const corpus = rows[0]!
    registerScenarioContract(scenario, {
      seededRows: { moderator_workload_daily_totals: corpus.rollups },
      forbidSequentialScans: ['moderator_workload_daily_totals', 'moderator_actions'],
      expectations: [
        {
          kind: 'maxProcessedRows',
          relation: 'moderator_workload_daily_totals',
          max: ACTORS * COMPLETED_DAYS,
        },
        { kind: 'maxProcessedRows', relation: 'moderator_actions', max: ACTORS },
        {
          kind: 'usesIndexes',
          indexes: [
            'idx_moderator_workload_daily_totals__community_id_day',
            'idx_moderator_actions__community__id',
          ],
        },
      ],
    })
    await runAndCapture(
      scenario,
      async () => {
        const result = await getModeratorWorkload(
          START,
          { type: 'community', communityId: fixture.communityIds[0]! },
          NOW,
        )
        assert.deepEqual(
          result.moderators.map(row => ({
            id: row.actor_user_id,
            total: row.total,
            counts: row.counts,
          })),
          fixture.expected,
        )
      },
      undefined,
      queryName,
      { exactCapturedNames: [queryName] },
    )
  } finally {
    restore()
    await using cleanup = await beginTransaction()
    await cleanup(sql`/* cleanupModeratorWorkloadCapacityActions */
      DELETE FROM moderator_actions WHERE id = ANY(${fixture.actionIds}::uuid[])`)
    await cleanup(sql`/* cleanupModeratorWorkloadCapacityCommunities */
      DELETE FROM communities WHERE id = ANY(${fixture.communityIds}::uuid[])`)
    await cleanup(sql`/* cleanupModeratorWorkloadCapacityUsers */
      DELETE FROM users WHERE id = ANY(${fixture.actorIds}::uuid[])`)
    await cleanup.commit()
  }
}

async function seedModeratorWorkload() {
  await using query = await beginTransaction()
  const slug = `workload-${randomUUID()}`
  const { rows: communities } = await query<{ id: string }>(sql`
    /* seedModeratorWorkloadCapacityCommunities */
    INSERT INTO communities (name, slug, created_by_id, created_via)
    SELECT 'Explain workload community', ${slug} || '-' || n, ${seedUser.id}, 'system'
    FROM generate_series(0, ${OTHER_COMMUNITIES}) n RETURNING id`)
  const communityIds = communities.map(row => row.id)
  const { rows: actors } = await query<{ id: string }>(sql`
    /* seedModeratorWorkloadCapacityActors */
    INSERT INTO users (username)
    SELECT ${slug} || '-actor-' || n FROM generate_series(1, ${ACTORS}) n RETURNING id`)
  const actorIds = actors.map(row => row.id)
  const targetCommunityId = communityIds[0]!
  await query(sql`
    /* seedModeratorWorkloadCapacityDailyTotals */
    INSERT INTO moderator_workload_daily_totals (day, community_id, actor_user_id, action_type, count)
    SELECT day::date, community.id, actor.id, 'warn'::moderator_action_types, (n / 2 + 1)
    FROM unnest(${actorIds}::uuid[]) WITH ORDINALITY actor(id, n)
    CROSS JOIN unnest(${communityIds}::uuid[]) community(id)
    CROSS JOIN generate_series(${COMPLETED_START_DAY}::date, ${COMPLETED_LAST_DAY}::date, interval '1 day') days(day)
    UNION ALL
    SELECT day::date, ${targetCommunityId}::uuid, actor.id, 'warn'::moderator_action_types, 500
    FROM unnest(${actorIds}::uuid[]) actor(id)
    CROSS JOIN (VALUES (${BEFORE_WINDOW_DAY}::date), (${AT_COMPLETED_END_DAY}::date)) days(day)`)
  const liveActionIds = Array.from({ length: ACTORS * communityIds.length }, (_, i) =>
    seedUuidAtTimestamp(LIVE_INSTANT.getTime(), 90_000 + i),
  )
  const preWindowPerCommunity = ACTORS * PRE_WINDOW_ACTION_DAYS
  const preWindowActionIds = Array.from(
    { length: preWindowPerCommunity * communityIds.length },
    (_, i) => {
      const withinCommunity = i % preWindowPerCommunity
      const dayOffset = Math.floor(withinCommunity / ACTORS) + 1
      const instantMs = utcDay(-COMPLETED_DAYS - dayOffset).getTime() + 12 * 3_600_000
      return seedUuidAtTimestamp(instantMs, 95_000 + i)
    },
  )
  const actionIds = [...liveActionIds, ...preWindowActionIds]
  await query(sql`
    /* seedModeratorWorkloadCapacityLiveActions */
    INSERT INTO moderator_actions (id, community_id, actor_user_id, target_user_id, action_type, reason)
    SELECT action.id, community.id, actor.id, ${seedUser.id}::uuid, 'ban'::moderator_action_types, 'Explain workload action'
    FROM unnest(${actorIds}::uuid[]) WITH ORDINALITY actor(id, member_number)
    CROSS JOIN unnest(${communityIds}::uuid[]) WITH ORDINALITY community(id, community_number)
    JOIN unnest(${liveActionIds}::uuid[]) WITH ORDINALITY action(id, ordinal)
      ON action.ordinal = (community.community_number - 1) * ${ACTORS} + actor.member_number
    UNION ALL
    SELECT action.id, community.id, actor.id, ${seedUser.id}::uuid, 'remove'::moderator_action_types, 'Explain pre-window workload action'
    FROM unnest(${actorIds}::uuid[]) WITH ORDINALITY actor(id, member_number)
    CROSS JOIN unnest(${communityIds}::uuid[]) WITH ORDINALITY community(id, community_number)
    CROSS JOIN generate_series(0, ${PRE_WINDOW_ACTION_DAYS - 1}) day_slot(n)
    JOIN unnest(${preWindowActionIds}::uuid[]) WITH ORDINALITY action(id, ordinal)
      ON action.ordinal = (community.community_number - 1) * ${preWindowPerCommunity} + day_slot.n * ${ACTORS} + actor.member_number`)
  await query.commit()
  const expected = actorIds
    .map((id, index) => {
      const warn = COMPLETED_DAYS * (Math.floor((index + 1) / 2) + 1)
      return { id, total: warn + 1, counts: { ban: 1, warn } }
    })
    .toSorted((a, b) => b.total - a.total || a.id.localeCompare(b.id))
    .slice(0, LEADERBOARD_SIZE)
  return { actorIds, communityIds, actionIds, expected }
}

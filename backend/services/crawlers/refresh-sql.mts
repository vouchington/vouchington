import sql from 'sql-template-strings'
import {
  getEntityRelationUrlTables,
  getEntityRelationUrlTablesWithElections,
} from '@services/entity-relations'

export const CRAWLER_REFRESH_CANDIDATE_HARD_MAX = 20
const CRAWLER_REFRESH_HEALTHY_RAW_MULTIPLIER = 5
const CRAWLER_REFRESH_HEALTHY_RAW_HARD_MAX =
  CRAWLER_REFRESH_CANDIDATE_HARD_MAX * CRAWLER_REFRESH_HEALTHY_RAW_MULTIPLIER
const TIER_1_AGE_DAYS = 7
const TIER_2_AGE_DAYS = 30
export function getHealthyRefreshRawLimit(limit: number, excludeCount: number): number {
  return Math.min(
    limit * CRAWLER_REFRESH_HEALTHY_RAW_MULTIPLIER + excludeCount,
    CRAWLER_REFRESH_HEALTHY_RAW_HARD_MAX,
  )
}

function buildTier1UrlConditionSql(): string {
  const positive = getEntityRelationUrlTablesWithElections().map(
    table =>
      `EXISTS (SELECT 1 FROM "${table}" er WHERE er.object_id = bw.url_id AND er.deleted_at IS NULL AND er.votes_score_net > 0)`,
  )
  return [
    ...positive,
    'EXISTS (SELECT 1 FROM user_profile_links upl WHERE upl.url_id = bw.url_id)',
  ].join(' OR ')
}

function buildTier2UrlConditionSql(): string {
  return getEntityRelationUrlTables()
    .map(
      table =>
        `EXISTS (SELECT 1 FROM "${table}" er WHERE er.object_id = bw.url_id AND er.deleted_at IS NULL)`,
    )
    .join(' OR ')
}

export function buildHealthyHostnameRefreshQuery(params: {
  hostnameId: string
  ageThresholdDays: number
  nowMs: number
  limit: number
  excludeUrlIds: string[]
  after?: { afterTimestamp: string | null; afterId: string }
}) {
  const { hostnameId, ageThresholdDays, nowMs, limit, excludeUrlIds, after } = params
  // Bound the healthy index walk by the latest due cutoff across Tier 1 (7d), Tier 2 (30d),
  // and the hostname's age_threshold_days, with a capped raw-read walk; evaluate tier/hostname
  // eligibility outside the CTE so non-due tier rows never cause an unbounded scan.
  const latestCutoff = new Date(nowMs - Math.min(ageThresholdDays, TIER_1_AGE_DAYS) * 86_400_000)
  const hostnameCutoff = new Date(nowMs - ageThresholdDays * 86_400_000)
  const tier1Cutoff = new Date(nowMs - TIER_1_AGE_DAYS * 86_400_000)
  const tier2Cutoff = new Date(nowMs - TIER_2_AGE_DAYS * 86_400_000)
  const rawLimit = getHealthyRefreshRawLimit(limit, excludeUrlIds.length)

  const query = sql`WITH bounded_walk AS NOT MATERIALIZED (
      SELECT s.url_id, s.last_fetch_succeeded_at,
        COALESCE(s.last_fetch_succeeded_at, '-infinity'::timestamptz) AS sort_key
      FROM url_crawl_states s
      WHERE s.hostname_id = ${hostnameId}::uuid
        AND (s.last_fetch_failed_at IS NULL OR s.last_fetch_failed_at < s.last_fetch_succeeded_at)
        AND COALESCE(s.last_fetch_succeeded_at, '-infinity'::timestamptz) <= ${latestCutoff}::timestamptz`
  if (after) {
    query.append(sql`
        AND (COALESCE(s.last_fetch_succeeded_at, '-infinity'::timestamptz), s.url_id)
          > (${after.afterTimestamp ?? '-infinity'}::timestamptz, ${after.afterId}::uuid)`)
  }
  query.append(sql`
      ORDER BY COALESCE(s.last_fetch_succeeded_at, '-infinity'::timestamptz) ASC, s.url_id ASC
      LIMIT LEAST(${rawLimit}::int, ${CRAWLER_REFRESH_HEALTHY_RAW_HARD_MAX}::int)
    )
    SELECT bw.url_id AS id, u.url, (elig.due AND u.url IS NOT NULL) AS eligible,
      to_char(bw.last_fetch_succeeded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_ts
    FROM bounded_walk bw
    LEFT JOIN LATERAL (
      SELECT (`)
  if (excludeUrlIds.length > 0) {
    query.append(sql`NOT (bw.url_id = ANY(${excludeUrlIds}::uuid[])) AND (`)
  }
  query
    .append(sql`bw.last_fetch_succeeded_at IS NULL
        OR CASE
          WHEN (`)
    .append(buildTier1UrlConditionSql())
    .append(sql`) THEN bw.last_fetch_succeeded_at <= ${tier1Cutoff}::timestamptz
          WHEN (`)
    .append(buildTier2UrlConditionSql())
    .append(sql`) THEN bw.last_fetch_succeeded_at <= ${tier2Cutoff}::timestamptz
          ELSE bw.last_fetch_succeeded_at <= ${hostnameCutoff}::timestamptz
        END`)
  if (excludeUrlIds.length > 0) {
    query.append(')')
  }
  return query.append(sql`
      ) AS due
    ) elig ON TRUE
    LEFT JOIN LATERAL (
      SELECT u.url
      FROM urls u
      WHERE elig.due
        AND u.id = bw.url_id
        AND u.hostname_id = ${hostnameId}::uuid
      LIMIT 1
    ) u ON TRUE
    ORDER BY bw.sort_key ASC, bw.url_id ASC`)
}

export function buildFailingHostnameRefreshQuery(params: {
  hostnameId: string
  cutoff: Date
  limit: number
  excludeUrlIds: string[]
}) {
  const { hostnameId, cutoff, limit, excludeUrlIds } = params
  const query = sql`WITH bounded_walk AS NOT MATERIALIZED (
      SELECT s.url_id, s.last_fetch_failed_at AS sort_key
      FROM url_crawl_states s
      WHERE s.hostname_id = ${hostnameId}::uuid
        AND s.last_fetch_failed_at IS NOT NULL
        AND (s.last_fetch_succeeded_at IS NULL OR s.last_fetch_failed_at >= s.last_fetch_succeeded_at)
        AND s.last_fetch_failed_at <= ${cutoff}::timestamptz`
  if (excludeUrlIds.length > 0) {
    query.append(sql` AND NOT (s.url_id = ANY(${excludeUrlIds}::uuid[]))`)
  }
  return query.append(sql`
      ORDER BY s.last_fetch_failed_at ASC, s.url_id ASC
      LIMIT LEAST(${limit}::int, ${CRAWLER_REFRESH_CANDIDATE_HARD_MAX}::int)
    )
    SELECT bw.url_id AS id, u.url
    FROM bounded_walk bw
    JOIN LATERAL (
      SELECT id, url FROM urls WHERE id = bw.url_id AND hostname_id = ${hostnameId}::uuid LIMIT 1
    ) u ON TRUE
    ORDER BY bw.sort_key ASC, bw.url_id ASC`)
}

import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import {
  getEntityRelationUrlTables,
  getEntityRelationUrlTablesWithElections,
  positiveVoteConditions,
} from '@services/entity-relations'
import type { CrawlDispatchLane } from '@queues/crawl-dispatch/types'
import { HTML_CRAWL_EXCLUSIVITY_SQL } from './html-crawl-eligibility-sql.mts'
import { CRAWL_DISPATCH_BATCH_MAX } from './work-limits.mts'

type EligibleTierLaneRow = {
  id: string
  eligible: true
  hostname_id: string
  hostname: string
  requests_per_second_limit: number | null
}

type IneligibleTierLaneRow = {
  id: string
  eligible: false
  hostname_id: null
  hostname: null
  requests_per_second_limit: null
}

type TierLaneRow = EligibleTierLaneRow | IneligibleTierLaneRow

type TierLaneQueryParams = {
  tier: 1 | 2
  lane: CrawlDispatchLane
  upperId: string
  afterId?: string
  cutoff: Date
  rawLimit: number
}

/** Read one bounded tier lane page from the primary so in-flight reservations are visible immediately. */
export async function readTierLanePage(params: TierLaneQueryParams): Promise<TierLaneRow[]> {
  const statement = sql`/* dispatchTierCrawlUrls */ `.append(buildTierLaneQuery(params))
  const { rows } = await write<TierLaneRow>(statement)
  return rows
}

/** Bounded peek for due failing tier rows at the cap boundary after the healthy lane ends. */
export async function peekTierFailingLane(params: {
  tier: 1 | 2
  upperId: string
  cutoff: Date
  rawLimit: number
}): Promise<Array<{ id: string; due: boolean }>> {
  // The peek checks only failing-lane due status. A due hit keeps the sweep going.
  // The next run applies hostname, Tier 1 exclusion, and HTML eligibility.
  const { tier, upperId, cutoff, rawLimit } = params
  const statement = sql`/* dispatchTierCrawlUrls:peekFailing */ `.append(
    buildTierWorkCandidates(tier === 1, upperId, rawLimit),
  ).append(sql`
      SELECT bw.url_id AS id, (due.url_id IS NOT NULL) AS due
      FROM bounded_walk bw
      LEFT JOIN LATERAL (
        SELECT s.url_id
        FROM url_crawl_states s
        WHERE s.url_id = bw.url_id
          AND s.last_fetch_failed_at IS NOT NULL
          AND (s.last_fetch_succeeded_at IS NULL OR s.last_fetch_failed_at >= s.last_fetch_succeeded_at)
          AND s.last_fetch_failed_at <= ${cutoff}::timestamptz
        LIMIT 1
      ) due ON TRUE
      ORDER BY bw.url_id ASC
    `)
  const { rows } = await write<{ id: string; due: boolean }>(statement)
  return rows
}

function buildTierLaneQuery(params: TierLaneQueryParams) {
  const { tier, lane, upperId, afterId, cutoff, rawLimit } = params
  const queryStatement = buildTierWorkCandidates(tier === 1, upperId, rawLimit, afterId)
  queryStatement.append(sql`
      SELECT
        bw.url_id AS id,
        (elig.hostname_id IS NOT NULL) AS eligible,
        elig.hostname_id,
        elig.hostname,
        elig.requests_per_second_limit
      FROM bounded_walk bw
      LEFT JOIN LATERAL (
        SELECT s.url_id
        FROM url_crawl_states s
        WHERE s.url_id = bw.url_id`)
  if (lane === 'healthy') {
    queryStatement.append(sql`
          AND (s.last_fetch_failed_at IS NULL OR s.last_fetch_failed_at < s.last_fetch_succeeded_at)
          AND COALESCE(s.last_fetch_succeeded_at, '-infinity'::timestamptz) <= ${cutoff}::timestamptz`)
  } else {
    queryStatement.append(sql`
          AND s.last_fetch_failed_at IS NOT NULL
          AND (s.last_fetch_succeeded_at IS NULL OR s.last_fetch_failed_at >= s.last_fetch_succeeded_at)
          AND s.last_fetch_failed_at <= ${cutoff}::timestamptz`)
  }
  queryStatement.append(sql`
        LIMIT 1
      ) due ON TRUE
      LEFT JOIN LATERAL (
        SELECT h.id AS hostname_id, h.hostname, h.requests_per_second_limit
        FROM urls u
        JOIN url_hostnames h ON h.id = u.hostname_id
        WHERE due.url_id IS NOT NULL
          AND u.id = due.url_id
          AND h.is_crawlable
          AND NOT h.is_blocked
          AND (h.network_backoff_ends_at IS NULL OR h.network_backoff_ends_at <= CURRENT_TIMESTAMP)
          AND (h.rate_limit_ends_at IS NULL OR h.rate_limit_ends_at <= CURRENT_TIMESTAMP)
    `)
  if (tier === 2) {
    const positive = positiveVoteConditions(getEntityRelationUrlTablesWithElections()).join(' OR ')
    queryStatement.append(`AND NOT (${positive}) AND NOT EXISTS (
      SELECT 1 FROM user_profile_links upl WHERE upl.url_id = u.id
    ) `)
  }
  queryStatement.append(HTML_CRAWL_EXCLUSIVITY_SQL)
  return queryStatement.append(sql`
        LIMIT 1
      ) elig ON TRUE
      ORDER BY bw.url_id ASC
  `)
}

function buildTierWorkCandidates(
  positiveOnly: boolean,
  upperId: string,
  rawLimit: number,
  afterId?: string,
) {
  const electionTables = new Set(getEntityRelationUrlTablesWithElections())
  const tables = positiveOnly ? [...electionTables] : getEntityRelationUrlTables()
  const sources = tables.map(table => ({
    text: `SELECT object_id AS url_id FROM "${table}" WHERE deleted_at IS NULL${
      positiveOnly
        ? ' AND votes_score_net > 0'
        : electionTables.has(table)
          ? ' AND votes_score_net <= 0'
          : ''
    }`,
    column: 'object_id',
  }))
  if (positiveOnly)
    sources.push({
      text: 'SELECT url_id FROM user_profile_links WHERE url_id IS NOT NULL',
      column: 'url_id',
    })
  const statement = sql`WITH bounded_walk AS NOT MATERIALIZED (SELECT url_id FROM (`
  for (const [index, source] of sources.entries()) {
    if (index > 0) statement.append(' UNION ')
    statement
      .append(source.text)
      .append(` AND ${source.column} < `)
      .append(sql`${upperId}::uuid`)
    if (afterId) statement.append(` AND ${source.column} > `).append(sql`${afterId}::uuid`)
  }
  return statement.append(
    sql`) rel ORDER BY url_id ASC LIMIT LEAST(${rawLimit}::int, ${CRAWL_DISPATCH_BATCH_MAX + 1}::int)) `,
  )
}

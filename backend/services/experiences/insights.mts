import { read, type QueryOptions } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils'
import type { Money } from '@ts-shared/money'
import sql from 'sql-template-strings'
import { buildPublicPostEligibilityFilter } from '@modules/feed-query-builders'
import { EXPERIENCE_TEMPLATES } from '@ts-shared/experiences'
import {
  getTopicExperienceInsightsRowCap,
  getTopicExperienceInsightsWindowYears,
  topicExperienceInsightsConfig,
} from './insights-config.mts'
import { mapMedianCreditLimits } from './insights-credit-limits.mts'

export type CreditScoreDistribution = Record<string, number>

export type TopicExperienceInsights = {
  total_count: number
  approved_count: number
  denied_count: number
  pending_count: number
  outcome_counts: Record<string, number>
  approval_rate: number | null
  median_credit_limits: Money[]
  credit_score_distribution: CreditScoreDistribution
}

function insightsWindowStart(windowYears: number): Date {
  const start = new Date()
  start.setUTCFullYear(start.getUTCFullYear() - windowYears)
  return start
}

function buildTopicExperienceInsightsQuery(
  topicIds: string[],
  bounds: { minId: string; rowCap: number },
  options?: { vertical?: string; includeFreeForm?: boolean },
) {
  // Keep the requested UUID spelling in result keys; compare only UUID-typed ids in SQL.
  // The year window bounds post_experience_topics.post_id so the (topic_id, post_id)
  // scan can stop. posts.id equals that post_id, so it does not need the same predicate.
  const query = sql`/* getTopicExperienceInsights */
    WITH sample AS (
      SELECT
        requested.topic_id,
        point.post_id,
        point.outcome,
        point.credit_score_range,
        point.credit_limit_minor_units,
        point.credit_limit_currency
      FROM UNNEST(${topicIds}::text[]) AS requested(topic_id)
      LEFT JOIN LATERAL (
        SELECT
          pdpt.post_id,
          experience.outcome,
          financial.credit_score_range,
          card_experience.credit_limit_minor_units,
          card_experience.credit_limit_currency_code AS credit_limit_currency
        FROM post_experience_topics pdpt
        JOIN posts ON posts.id = pdpt.post_id
        JOIN experiences experience ON experience.post_id = posts.id
        LEFT JOIN financial_experiences financial ON financial.post_id = experience.post_id
        LEFT JOIN credit_card_experiences card_experience ON card_experience.post_id = experience.post_id
        JOIN posts root_post ON root_post.id = COALESCE(posts.root_post_id, posts.id)
        WHERE pdpt.topic_id = requested.topic_id::uuid
          AND pdpt.post_id >= ${bounds.minId}
          AND posts.post_type = 'experience'
          AND `
  query.append(buildPublicPostEligibilityFilter('posts', 'root_post'))

  if (!options?.includeFreeForm) query.append(sql` AND experience.template_key IS NOT NULL`)

  if (options?.vertical && Object.hasOwn(EXPERIENCE_TEMPLATES, options.vertical)) {
    query.append(sql` AND experience.template_key = ${options.vertical}::experience_template_keys`)
  } else if (options?.vertical) {
    query.append(sql` AND FALSE`)
  }

  query.append(sql`
        ORDER BY pdpt.post_id DESC
        LIMIT `)
  // A bound LIMIT is invisible to a generic plan. The cap is already a
  // validated DynamicConfig integer, so it is written as a SQL literal.
  query.append(String(bounds.rowCap))
  query.append(sql`
      ) point ON TRUE
    ),
    outcomes AS (
      SELECT topic_id, outcome, COUNT(*)::int AS cnt
      FROM sample
      WHERE outcome IS NOT NULL AND outcome <> 'pending'
      GROUP BY topic_id, outcome
    ),
    dist AS (
      SELECT topic_id, credit_score_range, COUNT(*)::int AS cnt
      FROM sample
      WHERE credit_score_range IS NOT NULL
        AND outcome IS NOT NULL
        AND outcome <> 'pending'
      GROUP BY topic_id, credit_score_range
    ),
    medians AS (
      SELECT
        topic_id,
        credit_limit_currency AS currency_code,
        PERCENTILE_DISC(0.5) WITHIN GROUP (
          ORDER BY credit_limit_minor_units
        )::text AS amount
      FROM sample
      WHERE credit_limit_minor_units IS NOT NULL
        AND credit_limit_currency IS NOT NULL
        AND outcome IS NOT NULL
        AND outcome <> 'pending'
      GROUP BY topic_id, credit_limit_currency
    )
    SELECT sample.topic_id,
      COUNT(sample.post_id) FILTER (
        WHERE sample.outcome IS NOT NULL AND sample.outcome <> 'pending'
      )::int AS total_count,
      COUNT(*) FILTER (WHERE sample.outcome = 'approved')::int AS approved_count,
      COUNT(*) FILTER (WHERE sample.outcome = 'denied')::int AS denied_count,
      COUNT(*) FILTER (WHERE sample.outcome = 'pending')::int AS pending_count,
      COUNT(sample.post_id) FILTER (WHERE sample.outcome IS NULL)::int AS free_form_count,
      (
        SELECT COALESCE(JSONB_OBJECT_AGG(outcome, cnt), '{}')
        FROM outcomes WHERE outcomes.topic_id = sample.topic_id
      ) AS outcome_counts,
      (
        SELECT COALESCE(
          JSONB_AGG(
            JSONB_BUILD_OBJECT('currency_code', currency_code, 'amount', amount)
            ORDER BY currency_code
          ),
          '[]'
        )
        FROM medians WHERE medians.topic_id = sample.topic_id
      ) AS median_credit_limits,
      (
        SELECT COALESCE(JSONB_OBJECT_AGG(credit_score_range, cnt), '{}')
        FROM dist WHERE dist.topic_id = sample.topic_id
      ) AS credit_score_distribution
    FROM sample
    GROUP BY sample.topic_id
  `)
  return query
}

export async function getTopicExperienceInsights(
  topicId: string,
  options?: QueryOptions & { vertical?: string },
): Promise<TopicExperienceInsights> {
  return (await getTopicExperienceInsightsBatch([topicId], options)).get(topicId)!
}

export async function getTopicExperienceInsightsBatch(
  topicIds: string[],
  options?: QueryOptions & { vertical?: string },
): Promise<Map<string, TopicExperienceInsights>> {
  const uniqueIds = [...new Set(topicIds)]
  if (uniqueIds.length === 0) return new Map()
  const rows = await readTopicExperienceInsights(uniqueIds, options)
  return new Map(rows.map(row => [row.topic_id as string, mapTopicExperienceInsights(row)]))
}

export async function getTopicExperienceSummary(topicId: string) {
  const [row] = await readTopicExperienceInsights([topicId], { includeFreeForm: true })
  return {
    outcome_counts: (row?.outcome_counts ?? {}) as Record<string, number>,
    free_form_count: Number(row?.free_form_count ?? 0),
  }
}

async function readTopicExperienceInsights(
  topicIds: string[],
  options?: QueryOptions & { vertical?: string; includeFreeForm?: boolean },
) {
  await topicExperienceInsightsConfig.waitForInitialization()
  const query = buildTopicExperienceInsightsQuery(
    topicIds,
    {
      minId: getMinUuidv7ForDate(insightsWindowStart(getTopicExperienceInsightsWindowYears())),
      rowCap: getTopicExperienceInsightsRowCap(),
    },
    options,
  )
  const { rows } = await read(query.text, query.values, options)
  return rows
}

function mapTopicExperienceInsights(row: Record<string, unknown>): TopicExperienceInsights {
  const totalCount = Number(row.total_count ?? 0)
  const approvedCount = Number(row.approved_count ?? 0)
  return {
    total_count: totalCount,
    approved_count: approvedCount,
    denied_count: Number(row.denied_count ?? 0),
    pending_count: Number(row.pending_count ?? 0),
    outcome_counts: (row.outcome_counts ?? {}) as Record<string, number>,
    approval_rate: totalCount > 0 ? approvedCount / totalCount : null,
    median_credit_limits: mapMedianCreditLimits(row.median_credit_limits),
    credit_score_distribution: (row.credit_score_distribution ?? {}) as CreditScoreDistribution,
  }
}

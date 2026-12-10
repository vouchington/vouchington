import { read, type QueryOptions } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils'
import type { CurrencyCode, Money } from '@ts-shared/money'
import { parsePostgresMoneyAmount } from '@vouchington/utils/money'
import {
  getTopicExperienceInsightsRowCap,
  getTopicExperienceInsightsWindowYears,
  topicExperienceInsightsConfig,
} from './insights-config.mts'
import { buildTopicExperienceInsightsQuery } from './insights-query.mts'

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

  const medianCreditLimits = (
    (row.median_credit_limits ?? []) as {
      currency_code: CurrencyCode
      amount: string
    }[]
  ).map(median => ({
    amount: parsePostgresMoneyAmount(median.amount),
    currency: median.currency_code,
  }))

  return {
    total_count: totalCount,
    approved_count: approvedCount,
    denied_count: Number(row.denied_count ?? 0),
    pending_count: Number(row.pending_count ?? 0),
    outcome_counts: (row.outcome_counts ?? {}) as Record<string, number>,
    approval_rate: totalCount > 0 ? approvedCount / totalCount : null,
    median_credit_limits: medianCreditLimits,
    credit_score_distribution: (row.credit_score_distribution ?? {}) as CreditScoreDistribution,
  }
}

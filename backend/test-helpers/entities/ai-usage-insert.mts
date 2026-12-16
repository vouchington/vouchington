import { v7 as uuidv7 } from 'uuid'
import type { TestAiUsageDateReservation } from './ai-usage-date-reservation.mts'
import { AI_USAGE_DAY_MS } from '../ai-usage-date-grid.mts'
import type { FiniteValue } from '@data-stores/psql/finite-values/index'
import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'

type InsertTestAiUsageRecordOptions = {
  communityId?: string | null
  postId?: string | null
  classifierRunId?: string | null
  latencyMs?: number | null
  agentSlug?: string
  provider?: 'anthropic' | 'openai' | 'gemini' | 'typesafe'
  transport?: FiniteValue<'ai_provider_transports'>
  model?: string
  serviceTier?: string
  inputTokens?: number
  cachedInputTokens?: number
  cacheWrite5mInputTokens?: number
  cacheWrite1hInputTokens?: number
  outputTokens?: number
  costMicrounits?: number | string | null
  currencyCode?: 'usd' | 'eur' | null
  // 'unpriced' forces cost_microunits to NULL regardless of costMicrounits, matching the real
  // recordAiUsage convention (calcCostMicrounits found no pricing-table entry for the
  // model/service-tier) -- see backend/services/ai-usage/__tests__/daily-total.test.mts.
  pricingStatus?: 'priced' | 'unpriced'
}

// The reservation owns the adjacent days too. Boundary tests can place a row
// immediately before or after the day without writing outside that window.
export async function insertTestAiUsageRecord(
  reservation: TestAiUsageDateReservation,
  options: InsertTestAiUsageRecordOptions & { offsetMs?: number } = {},
): Promise<string> {
  const offset = options.offsetMs ?? AI_USAGE_DAY_MS / 2
  if (!Number.isSafeInteger(offset) || offset < -1 || offset > AI_USAGE_DAY_MS)
    throw new RangeError('AI usage timestamp outside reserved day boundaries')
  const msecs = Date.parse(`${reservation.day}T00:00:00.000Z`) + offset
  return insertUsage(uuidv7({ msecs }), options)
}

// Authenticated routes need the live clock, including a possible UTC midnight
// rollover. AGENTS.md: lower the cap with dynamic config, never seed past it.
export async function insertTestAiUsageRecordToday(base: Date, dayOffset: 0 | 1) {
  const msecs = Date.UTC(
    base.getUTCFullYear(),
    base.getUTCMonth(),
    base.getUTCDate() + dayOffset,
    12,
  )
  return insertUsage(uuidv7({ msecs }), { costMicrounits: 1 })
}

async function insertUsage(id: string, options: InsertTestAiUsageRecordOptions): Promise<string> {
  const {
    communityId = null,
    postId = null,
    classifierRunId = null,
    latencyMs = null,
    agentSlug = 'test-moderator',
    provider = 'openai',
    transport = 'direct',
    model = 'gpt-6-luna',
    serviceTier = 'flex',
    inputTokens = 100,
    cachedInputTokens = 0,
    cacheWrite5mInputTokens = 0,
    cacheWrite1hInputTokens = 0,
    outputTokens = 50,
    costMicrounits = 25,
    currencyCode = 'usd',
    pricingStatus = 'priced',
  } = options
  // ai_usage_records_check requires cost_microunits AND currency_code to be NULL together when
  // unpriced -- both or neither, per the real recordAiUsage convention.
  const resolvedCostMicrounits = pricingStatus === 'unpriced' ? null : costMicrounits
  const resolvedCurrencyCode = pricingStatus === 'unpriced' ? null : currencyCode
  const { rows } = await write<{ id: string }>(sql`/* insertTestAiUsageRecord */
    WITH registered_tier AS (
      INSERT INTO ai_service_tiers (service_tier) VALUES (${serviceTier})
      ON CONFLICT (service_tier) DO UPDATE SET service_tier = EXCLUDED.service_tier
      RETURNING id
    )
    INSERT INTO ai_usage_records (
      id, community_id, post_id, classifier_run_identity_id, latency_milliseconds, agent_slug,
      model_provider, provider_transport, model, service_tier_id, input_tokens,
      cached_input_tokens, cache_write_5m_input_tokens, cache_write_1h_input_tokens, output_tokens,
      pricing_status, cost_microunits, currency_code
    )
    SELECT
      ${id}, ${communityId}, ${postId}, ${classifierRunId},
      ${latencyMs}, ${agentSlug}, ${provider}, ${transport}, ${model}, registered_tier.id,
      ${inputTokens}, ${cachedInputTokens}, ${cacheWrite5mInputTokens}, ${cacheWrite1hInputTokens},
      ${outputTokens}, ${pricingStatus}, ${resolvedCostMicrounits}, ${resolvedCurrencyCode}
    FROM registered_tier
    RETURNING id
  `)
  return rows[0]!.id
}

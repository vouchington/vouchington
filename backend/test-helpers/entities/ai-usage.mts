import type { FiniteValue } from '@data-stores/psql/finite-values/index'
import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { getMinUuidv7ForDate } from '@vouchington/uuid-v7'

export * from './ai-usage-classifier-runs.mts'

export * from './ai-usage-insert.mts'

export type TestAiUsageRecordRow = {
  prompt_version_id: string | null
  resolved_model: string | null
  model_provider: string
  provider_transport: FiniteValue<'ai_provider_transports'>
  model: string
  service_tier_id: string
  input_tokens: number
  cached_input_tokens: number
  cache_write_5m_input_tokens: number
  cache_write_1h_input_tokens: number
  output_tokens: number
  reasoning_output_tokens: number
  pricing_status: string
  cost_microunits: string | null
  community_id: string | null
}

/**
 * Looks up the most recent ai_usage_records row for a given agent + post, or null if none
 * exists yet. Wait for the owned recording operation to complete before checking this snapshot.
 */
export async function findAiUsageRecordForPost(
  postId: string,
  agentSlug: string,
): Promise<TestAiUsageRecordRow | null> {
  const { rows } = await read<TestAiUsageRecordRow>(sql`/* findAiUsageRecordForPost */
    SELECT
      prompt_version_id, resolved_model, model_provider, provider_transport, model, tier.service_tier AS service_tier_id,
      input_tokens, cached_input_tokens,
      cache_write_5m_input_tokens, cache_write_1h_input_tokens, output_tokens,
      reasoning_output_tokens, pricing_status, cost_microunits, community_id
    FROM ai_usage_records record
    JOIN ai_service_tiers tier ON tier.id = record.service_tier_id
    WHERE post_id = ${postId} AND agent_slug = ${agentSlug}
    ORDER BY record.id DESC
    LIMIT 1
  `)
  return rows[0] ?? null
}

/** Reads the newest ledger row for a fixture-owned community and workload. */
export async function findAiUsageRecordForCommunity(
  communityId: string,
  agentSlug: string,
): Promise<TestAiUsageRecordRow | null> {
  const { rows } = await read<TestAiUsageRecordRow>(sql`/* findAiUsageRecordForCommunity */
    SELECT
      prompt_version_id, resolved_model, model_provider, provider_transport, model, tier.service_tier AS service_tier_id,
      input_tokens, cached_input_tokens,
      cache_write_5m_input_tokens, cache_write_1h_input_tokens, output_tokens,
      reasoning_output_tokens, pricing_status, cost_microunits, community_id
    FROM ai_usage_records record
    JOIN ai_service_tiers tier ON tier.id = record.service_tier_id
    WHERE record.community_id = ${communityId} AND record.agent_slug = ${agentSlug}
    ORDER BY record.id DESC
    LIMIT 1
  `)
  return rows[0] ?? null
}

/**
 * For agents with no post/community scope (e.g. story-post, which generates a title/summary
 * before a post exists). Every row for these agents has post_id/community_id NULL, so there is
 * no foreign key to disambiguate concurrent test writes on a dirty database -- pass the exact
 * input/output token counts the test's mocked response used instead.
 */
export async function findAiUsageRecordForAgent(
  agentSlug: string,
  usage: { inputTokens: number; outputTokens: number },
): Promise<TestAiUsageRecordRow | null> {
  const { rows } = await read<TestAiUsageRecordRow>(sql`/* findAiUsageRecordForAgent */
    SELECT
      prompt_version_id, resolved_model, model_provider, provider_transport, model, tier.service_tier AS service_tier_id,
      input_tokens, cached_input_tokens,
      cache_write_5m_input_tokens, cache_write_1h_input_tokens, output_tokens,
      reasoning_output_tokens, pricing_status, cost_microunits, community_id
    FROM ai_usage_records record
    JOIN ai_service_tiers tier ON tier.id = record.service_tier_id
    WHERE agent_slug = ${agentSlug}
      AND input_tokens = ${usage.inputTokens}
      AND output_tokens = ${usage.outputTokens}
    ORDER BY record.id DESC
    LIMIT 1
  `)
  return rows[0] ?? null
}

/**
 * Counts rows for a fixture-owned agent, optionally narrowed to exact token usage and UTC day.
 * findAiUsageRecordForAgent's LIMIT 1 cannot distinguish a retried provider call.
 */
export async function countAiUsageRecordsForAgent(
  agentSlug: string,
  usage?: { inputTokens: number; outputTokens: number },
  day?: string,
): Promise<number> {
  const query = sql`/* countAiUsageRecordsForAgent */
    SELECT COUNT(*) AS count FROM ai_usage_records WHERE agent_slug = ${agentSlug}
  `
  if (usage) {
    query.append(
      sql` AND input_tokens = ${usage.inputTokens} AND output_tokens = ${usage.outputTokens}`,
    )
  }
  if (day) {
    const dayStartMs = Date.parse(`${day}T00:00:00.000Z`)
    query.append(sql` AND id >= ${getMinUuidv7ForDate(new Date(dayStartMs))}
      AND id < ${getMinUuidv7ForDate(new Date(dayStartMs + 24 * 60 * 60 * 1000))}`)
  }
  const { rows } = await read<{ count: string }>(query)
  return Number(rows[0]?.count ?? 0)
}

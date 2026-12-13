import { read, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { MODEL_PRICES } from '@modules/model-providers/pricing-table'
import type { ModelUsage } from '@vouchington/ai/providers'
import { getUsageCostMicrounits } from '@vouchington/ai/usage'

export interface RecordAiUsageOptions {
  /** The community this call is scoped to, if any. Most non-moderation agents have none. */
  communityId?: string | null
  postId?: string | null
  /**
   * The classifier run whose reserved provider attempt made this call. Only classifier clients set
   * it; the per-run usage report (`@services/classifier-runs`) joins on it.
   */
  classifierRunId?: string | null
  /** Milliseconds from the request leaving to the response body being read, when measured. */
  latencyMs?: number | null
  /** Batch results can be polled repeatedly. Claim the response and its usage in one statement. */
  replayResponseId?: string
  agentSlug: string
  promptVersionId?: string
  resolvedModel?: string
  /** `anthropic`, `openai`, `gemini` or `typesafe`; the `ai_model_providers` finite set guards the column. */
  provider: string
  /** How the call reached the provider (direct API, or the typesafe jev transport). */
  transport: string
  /** The model the provider actually served (`response.model`), not the requested alias. */
  model: string
  /** The service tier the provider actually served, not the requested tier. */
  serviceTier: string
  usage: ModelUsage
  /**
   * The response's true creation time (the request's start time), for a background
   * response recorded after its request day. daily-total.mts buckets spend by id-range, and
   * ai_usage_records.id's UUIDv7 timestamp otherwise defaults to "now" -- the moment this INSERT
   * runs, not the moment the request started -- so a response created before UTC midnight but
   * recorded after it would misattribute its cost to the following day. Foreground callers also
   * supply their request start time when available.
   */
  createdAt?: Date
}

export async function recordAiUsage(options: RecordAiUsageOptions): Promise<void> {
  const tierId = await registerAiUsageTier(options.serviceTier)
  await insertAiUsage(options, tierId)
}

async function registerAiUsageTier(serviceTier: string): Promise<string> {
  const { rows: existing } = await read<{ id: string }>(sql`/* findAiUsageTier */
    SELECT id FROM ai_service_tiers WHERE service_tier = ${serviceTier}
  `)
  if (existing[0]?.id) return existing[0].id
  const { rows: inserted } = await write<{ id: string }>(sql`/* registerAiUsageTier */
    INSERT INTO ai_service_tiers (service_tier) VALUES (${serviceTier})
    ON CONFLICT (service_tier) DO NOTHING
    RETURNING id`)
  if (inserted[0]?.id) return inserted[0].id
  const { rows: raced } = await write<{ id: string }>(sql`/* findRegisteredAiUsageTier */
    SELECT id FROM ai_service_tiers WHERE service_tier = ${serviceTier}
  `)
  const id = raced[0]?.id
  if (!id) throw new Error('AI service tier registration returned no row')
  return id
}

async function insertAiUsage(options: RecordAiUsageOptions, tierId: string): Promise<void> {
  const {
    communityId,
    postId,
    classifierRunId,
    latencyMs,
    agentSlug,
    provider,
    transport,
    model,
    serviceTier,
    usage,
    createdAt,
  } = options
  const costMicrounits = getUsageCostMicrounits(
    { provider, model, serviceTier, usage },
    MODEL_PRICES,
  )
  const statement = sql`/* recordAiUsage */
    WITH proposed AS (
      SELECT uuidv7(COALESCE(${createdAt ?? null}::timestamptz - clock_timestamp(), INTERVAL '0')) AS ai_usage_record_id
    )`
  if (options.replayResponseId !== undefined) {
    statement.append(sql`, claimed AS (
        INSERT INTO ai_usage_provider_response_keys (response_id, ai_usage_record_id)
        SELECT ${options.replayResponseId}, ai_usage_record_id FROM proposed
        ON CONFLICT (response_id) DO NOTHING
        RETURNING ai_usage_record_id
      )`)
  }
  statement.append(sql`
    INSERT INTO ai_usage_records (
      id,
      community_id,
      post_id,
      classifier_run_identity_id,
      prompt_version_id,
      resolved_model,
      agent_slug,
      model_provider,
      provider_transport,
      model,
      service_tier_id,
      input_tokens,
      cached_input_tokens,
      cache_write_5m_input_tokens,
      cache_write_1h_input_tokens,
      output_tokens,
      reasoning_output_tokens,
      latency_milliseconds,
      pricing_status,
      cost_microunits,
      currency_code
    )
    SELECT ai_usage_record_id,
      ${communityId ?? null},
      ${postId ?? null},
      ${classifierRunId ?? null},
      ${options.promptVersionId ?? null},
      ${options.resolvedModel ?? null},
      ${agentSlug},
      ${provider},
      ${transport},
      ${model},
      ${tierId},
      ${usage.inputTokens},
      ${usage.cacheReadTokens},
      ${usage.cacheWrite5mTokens},
      ${usage.cacheWrite1hTokens},
      ${usage.outputTokens},
      ${usage.reasoningOutputTokens},
      ${latencyMs ?? null},
      ${costMicrounits === null ? 'unpriced' : 'priced'},
      ${costMicrounits},
      ${costMicrounits === null ? null : 'usd'}`)
  statement.append(options.replayResponseId === undefined ? ' FROM proposed' : ' FROM claimed')
  await write(statement)
}

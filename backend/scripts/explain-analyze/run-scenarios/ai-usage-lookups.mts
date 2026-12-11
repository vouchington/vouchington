import { randomUUID } from 'node:crypto'
import { write } from '@data-stores/psql'
import { recordAiUsage } from '@services/ai-usage/record'
import { getMinUuidv7ForDate } from '@vouchington/uuid-v7'
import sql from 'sql-template-strings'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'

const usage = {
  inputTokens: 10,
  cacheReadTokens: 0,
  cacheWrite5mTokens: 0,
  cacheWrite1hTokens: 0,
  outputTokens: 2,
  reasoningOutputTokens: 0,
}

export async function runAiUsageLookupScenarios(): Promise<void> {
  const month = new Date()
  const serviceTier = `explain-ai-tier-${randomUUID()}`
  const noiseTiers = Array.from({ length: 1000 }, (_, index) => `${serviceTier}-noise-${index}`)
  const agentSlug = `explain-ai-usage-${randomUUID()}`
  const options = {
    agentSlug,
    provider: 'openai',
    transport: 'direct',
    model: 'gpt-6-luna',
    serviceTier,
    usage,
  }
  const lower = getMinUuidv7ForDate(
    new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), 1)),
  )
  const upper = getMinUuidv7ForDate(
    new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1)),
  )
  try {
    await write(sql`/* explainAiUsageTierNoise */
      INSERT INTO ai_service_tiers (service_tier)
      SELECT tier FROM unnest(${noiseTiers}::text[]) AS tier
      ORDER BY tier ON CONFLICT (service_tier) DO NOTHING
    `)
    await recordAiUsage(options)
    await write('/* explainAiUsageTierStatistics */ ANALYZE ai_service_tiers')
    registerScenarioContract('ai-usage-tier-existing', {
      expectations: [
        { kind: 'queryBinds', token: 'service_tier' },
        { kind: 'usesIndexes', indexes: ['ai_service_tiers_service_tier_key'] },
        { kind: 'maxProcessedRows', relation: 'ai_service_tiers', max: 2 },
      ],
    })
    await runAndCapture(
      'ai-usage-tier-existing',
      () => recordAiUsage(options),
      undefined,
      'findAiUsageTier',
      { exactCapturedNames: ['findAiUsageTier', 'recordAiUsage'] },
    )
  } finally {
    await write(sql`/* explainAiUsageLookupCleanup:rows */
      DELETE FROM ai_usage_records
      WHERE id >= ${lower}::uuid AND id < ${upper}::uuid
        AND agent_slug = ${agentSlug}
    `)
    await write(sql`/* explainAiUsageLookupCleanup:tier */
      DELETE FROM ai_service_tiers WHERE service_tier = ANY(${[serviceTier, ...noiseTiers]}::text[])
    `)
  }
}

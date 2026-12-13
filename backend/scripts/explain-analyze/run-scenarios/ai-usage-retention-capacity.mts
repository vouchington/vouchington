import { runDataRetentionCleanup } from '@services/data-retention/cleanup'
import { mutatePage } from '@services/data-retention/cleanup-histories-queries'
import { historyRunCutoff } from '@services/data-retention/cleanup-history-run'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { beginTransaction, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture, seedUser } from '../run-support.mts'
import { AI_USAGE_TOTAL_RAW_ROWS } from '../seed-data/ai-usage-totals.mts'
import { seedUuidAtTimestamp } from '../seed-data/common.mts'
import { seedAiUsageRetentionCapacity } from './ai-usage-retention-capacity-fixture.mts'

const MONTH_ROWS = 2_500
const BATCH_SIZE = 128
const NEIGHBOR_ROWS = 250
const june = new Date('2083-06-30T00:00:00Z')
const july = new Date('2083-07-01T00:00:00Z')
const now = new Date('2084-02-01T00:00:00Z')
const recent = new Date('2084-01-01T00:00:00Z')
const monthStarts = ['2083-06-01', '2083-07-01']
const seededAmounts = [10, 11]

export async function runAiUsageRetentionCapacityScenario() {
  const scenario = 'ai-usage-retention-monthly-fold'
  const records = 'ai_usage_records'
  const {
    rows: [reserved],
  } = await write<{ in_use: boolean }>(sql`
    /* checkAiUsageRetentionCapacityMonths */
    SELECT EXISTS (SELECT 1 FROM ai_usage_global_monthly_rollups WHERE month_start_on = ANY(${monthStarts}::date[]))
      AS in_use
  `)
  assert.equal(reserved?.in_use, false, 'The EXPLAIN fixture must own its months')
  const prefix = `explain-ai-retention-${randomUUID()}`
  const juneIds = Array.from({ length: NEIGHBOR_ROWS }, (_, i) =>
    seedUuidAtTimestamp(june.getTime() + i, i),
  )
  const julyIds = Array.from({ length: MONTH_ROWS }, (_, i) =>
    seedUuidAtTimestamp(july.getTime() + i, i),
  )
  const recentId = seedUuidAtTimestamp(recent.getTime(), 0)
  const responseKeyId = seedUuidAtTimestamp(recent.getTime(), 1)
  const keptId = julyIds[0]!
  const ids = [...juneIds, ...julyIds, recentId]
  const {
    rows: [community],
  } = await write<{ id: string }>(sql`
    /* seedAiUsageRetentionCapacity:community */
    INSERT INTO communities (name, slug, created_via, created_by_id)
    VALUES ('Explain AI retention', ${prefix}, 'system', ${seedUser.id}) RETURNING id
  `)
  const communityId = community!.id
  const {
    rows: [tier],
  } = await write<{ id: string }>(sql`
    /* seedAiUsageRetentionCapacity:tier */
    INSERT INTO ai_service_tiers (service_tier) VALUES (${prefix}) RETURNING id
  `)
  const tierId = tier!.id

  try {
    await seedAiUsageRetentionCapacity({
      ids,
      communityId,
      prefix,
      tierId,
      responseKeyId,
      keptId,
      monthStarts,
      seededAmounts,
    })

    await write(`/* analyzeAiUsageRetentionCapacity */
      ANALYZE ai_usage_records, ai_usage_provider_response_keys,
        ai_usage_community_monthly_rollups, ai_usage_global_monthly_rollups`)
    registerScenarioContract(scenario, {
      expectations: [
        { kind: 'maxProcessedRows', relation: records, max: BATCH_SIZE * 2 },
        { kind: 'maxPartitionLeaves', parent: records, max: 1 },
      ],
      seededRows: { ai_usage_records: AI_USAGE_TOTAL_RAW_ROWS + ids.length },
    })
    // Reinserting the deleted IDs leaves old and new index entries interleaved while
    // another snapshot is open. Roll back the page so EXPLAIN sees the original rows.
    const cutoff = await historyRunCutoff('ai_usage_records', now)
    await runAndCapture(
      scenario,
      async () => {
        await using query = await beginTransaction()
        const changed = await mutatePage(
          query,
          'ai_usage_records',
          julyIds.slice(0, BATCH_SIZE),
          cutoff,
        )
        assert.equal(changed, BATCH_SIZE - 1)
        await query.rollback()
      },
      undefined,
      'foldExpiredAiUsage',
    )

    // Exercise the full sweep against the same page after both plan captures.
    const result = await runDataRetentionCleanup(
      { batchSize: BATCH_SIZE, maxBatches: 1 },
      {
        families: ['histories'],
        histories: {
          kinds: ['ai_usage_records'],
          now,
          lowerBoundDate: july,
          upperBoundDate: recent,
        },
      },
    )
    assert.deepEqual(result.histories.ai_usage_records, {
      scanned: BATCH_SIZE,
      changed: BATCH_SIZE - 1,
      hasMore: true,
    })
    const { rows: remaining } = await write<{ id: string }>(sql`
          /* inspectAiUsageRetentionCapacity:remaining */
          SELECT id FROM ai_usage_records WHERE id = ANY(${ids}::uuid[]) ORDER BY id
        `)
    assert.deepEqual(
      remaining.map(row => row.id),
      [...juneIds, keptId, ...julyIds.slice(BATCH_SIZE), recentId],
    )
    const { rows: keys } = await write<{ ai_usage_record_id: string }>(sql`
          /* inspectAiUsageRetentionCapacity:responseKey */
          SELECT ai_usage_record_id FROM ai_usage_provider_response_keys WHERE id = ${responseKeyId}
        `)
    assert.deepEqual(keys, [{ ai_usage_record_id: keptId }])
    const { rows: rollups } = await write<{
      count: number
      input: number
      output: number
      cost: number
    }>(sql`
          /* inspectAiUsageRetentionCapacity:rollups */
          SELECT request_count::integer AS count, input_tokens::integer AS input,
            output_tokens::integer AS output, cost_microunits::integer AS cost
          FROM (
            SELECT 0 AS scope, month_start_on, request_count, input_tokens, output_tokens, cost_microunits
            FROM ai_usage_global_monthly_rollups WHERE month_start_on = ANY(${monthStarts}::date[])
            UNION ALL
            SELECT 1, month_start_on, request_count, input_tokens, output_tokens, cost_microunits
            FROM ai_usage_community_monthly_rollups WHERE community_id = ${communityId}
          ) AS rollups ORDER BY scope, month_start_on
        `)
    const expected = [seededAmounts[0]!, seededAmounts[1]! + BATCH_SIZE - 1].map(count => ({
      count,
      input: count * 20,
      output: count * 5,
      cost: count * 2,
    }))
    assert.deepEqual(rollups, [...expected, ...expected])
  } finally {
    await using query = await beginTransaction()
    await query(sql`/* cleanupAiUsageRetentionCapacity:raw */
      DELETE FROM ai_usage_records WHERE id = ANY(${ids}::uuid[]) AND agent_slug = ${prefix}`)
    await query(sql`/* cleanupAiUsageRetentionCapacity:globalRollups */
      DELETE FROM ai_usage_global_monthly_rollups WHERE month_start_on = ANY(${monthStarts}::date[])`)
    await query(sql`/* cleanupAiUsageRetentionCapacity:community */
      DELETE FROM communities WHERE id = ${communityId}`)
    await query(sql`/* cleanupAiUsageRetentionCapacity:tier */
      DELETE FROM ai_service_tiers WHERE id = ${tierId}`)
    await query.commit()
  }
}

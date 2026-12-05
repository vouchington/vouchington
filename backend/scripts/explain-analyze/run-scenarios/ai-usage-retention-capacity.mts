import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { beginTransaction, write } from '@data-stores/psql'
import {
  buildMonthlyPartitionName,
  createMonthlyPartitions,
} from '@vouchington/postgres/partitions'
import sql from 'sql-template-strings'
import { clearCapturedQueries } from '@voucha/test-helpers/explain-analyze'
import { cleanupPartitionsWithSchedulerPasses } from '@voucha/test-helpers/partition-retirement-passes'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture, seedUser } from '../run-support.mts'
import { AI_USAGE_TOTAL_RAW_ROWS } from '../seed-data/ai-usage-totals.mts'
import { seedUuidAtTimestamp } from '../seed-data/common.mts'
import { seedAiUsageRetentionCapacity } from './ai-usage-retention-capacity-fixture.mts'

const MONTH_ROWS = 25_000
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
  const dates = [june, july, recent]
  const months = dates.map(date =>
    buildMonthlyPartitionName(records, date.getUTCFullYear(), date.getUTCMonth() + 1),
  )
  const {
    rows: [reserved],
  } = await write<{ in_use: boolean }>(sql`
    /* checkAiUsageRetentionCapacityMonths */
    SELECT EXISTS (SELECT 1 FROM unnest(${months}::text[]) AS owned(name) WHERE to_regclass(owned.name) IS NOT NULL)
      OR EXISTS (SELECT 1 FROM ai_usage_global_monthly_rollups WHERE month_start_on = ANY(${monthStarts}::date[]))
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

  const resetFixture = () =>
    seedAiUsageRetentionCapacity({
      ids,
      communityId,
      prefix,
      tierId,
      responseKeyId,
      keptId,
      monthStarts,
      seededAmounts,
    })

  let monthsCreated = false
  try {
    await using setup = await beginTransaction()
    // The late shard owns these reserved months in the disposable EXPLAIN database.
    for (const date of dates) {
      await createMonthlyPartitions(setup, {
        tables: [{ table: records, pastMonths: 0, futureMonths: 0 }],
        baseDate: date,
      })
    }
    await setup.commit()
    monthsCreated = true
    await resetFixture()
    await write(`/* analyzeAiUsageRetentionCapacity */
      ANALYZE ai_usage_records, ai_usage_provider_response_keys,
        ai_usage_community_monthly_rollups, ai_usage_global_monthly_rollups`)
    registerScenarioContract(scenario, {
      expectations: [
        { kind: 'maxProcessedRows', relation: records, max: MONTH_ROWS },
        { kind: 'maxPartitionLeaves', parent: records, max: 1 },
      ],
      seededRows: { ai_usage_records: AI_USAGE_TOTAL_RAW_ROWS + ids.length },
    })
    await runAndCapture(
      scenario,
      async () => {
        // A refused attempt rolled back; its captured statements are dropped so only the pass
        // that compacted the partition is explained.
        const result = await cleanupPartitionsWithSchedulerPasses(
          now,
          {
            feedbackBatchSize: 1,
            maxHeldRows: 1,
            scheduledAiUsageRebuild: true,
            target: { table: records, monthStart: july },
          },
          clearCapturedQueries,
        )
        assert.deepEqual(result, {
          outcomes: [{ table: records, partition: months[1], outcome: 'compacted' }],
          hasMore: false,
        })
        const { rows: remaining } = await write<{ id: string }>(sql`
          /* inspectAiUsageRetentionCapacity:remaining */
          SELECT id FROM ai_usage_records WHERE id = ANY(${ids}::uuid[]) ORDER BY id
        `)
        assert.deepEqual(
          remaining.map(row => row.id),
          [...juneIds, keptId, recentId],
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
        const expected = [seededAmounts[0]!, seededAmounts[1]! + MONTH_ROWS - 1].map(count => ({
          count,
          input: count * 20,
          output: count * 5,
          cost: count * 2,
        }))
        assert.deepEqual(rollups, [...expected, ...expected])
      },
      undefined,
      'retireAiUsagePartition:fold',
      { afterCapture: resetFixture },
    )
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
    if (monthsCreated) {
      for (const month of months) {
        await query(`/* detachAiUsageRetentionCapacityMonth */
          ALTER TABLE ai_usage_records DETACH PARTITION ${month}`)
        await query(`/* cleanupAiUsageRetentionCapacityMonth */ DROP TABLE ${month}`)
      }
    }
    await query.commit()
  }
}

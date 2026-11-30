import { describe, it, expect, vi } from 'vitest'
import { ai_agents } from '@queues/ai-agents/queues'
import type {
  BackfillReportJudgementsJobData,
  ReportJudgementJobData,
} from '@queues/ai-agents/types'
import { moderationReportsWorkConfig } from '@services/moderation-reports/work-limits'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { insertTestReportJudgement, readAllQueueJobs } from '@voucha/test-helpers'
import { withTestJudgementBackfillRun } from '@voucha/test-helpers/report-judgement-backfill-fixture'
import { processAIAgent } from '../processors.mts'

function run(data: BackfillReportJudgementsJobData) {
  return processAIAgent({
    name: 'backfill_report_judgements',
    data,
  } as Parameters<typeof processAIAgent>[0])
}

async function readFixtureJudgements(postIds: readonly string[]) {
  const jobs = await readAllQueueJobs(ai_agents)
  return jobs
    .flatMap(job => {
      const data = job.data as ReportJudgementJobData
      return job.name === 'report-judgement' && postIds.includes(data.entity_id)
        ? [{ postId: data.entity_id, reportId: data.triggering_report_id }]
        : []
    })
    .toSorted((left, right) => left.postId.localeCompare(right.postId))
}

async function readContinuations(before: string) {
  const jobs = await readAllQueueJobs(ai_agents)
  return jobs
    .filter(job => job.name === 'backfill_report_judgements')
    .map(job => job.data as BackfillReportJudgementsJobData)
    .filter(data => data.before === before)
}

describe('processBackfillReportJudgements', () => {
  it('queues the next bounded slice with its cursor after the judgements are admitted', async () => {
    const restore = overrideDynamicConfigFieldsForTest(moderationReportsWorkConfig, {
      backfill_batch_size: 1,
      backfill_max_batches_per_run: 2,
    })
    try {
      await withTestJudgementBackfillRun(async ({ postIds, reportIds, after, before }) => {
        const startingCursor: BackfillReportJudgementsJobData = {
          target_kind: 'post',
          after,
          before,
        }
        const expected = postIds.map((postId, index) => ({ postId, reportId: reportIds[index] }))
        await insertTestReportJudgement({
          entityType: 'post',
          entityId: postIds[1]!,
          triggeringReportId: reportIds[1]!,
        })
        const code = 'TEST_BACKFILL_ADMISSION_FAILED'
        const failure = Object.assign(new Error('Injected backfill admission failure'), { code })
        const failAdmission = vi.spyOn(ai_agents, 'addBulk').mockRejectedValueOnce(failure)
        try {
          await expect(run(startingCursor)).rejects.toMatchObject({ code })
        } finally {
          failAdmission.mockRestore()
        }
        expect(await readFixtureJudgements(postIds)).toEqual([])
        expect(await readContinuations(before)).toEqual([])

        expect(await run(startingCursor)).toEqual({ enqueued: 1, hasMore: true })
        expect(await readFixtureJudgements(postIds)).toEqual(expected.slice(0, 1))
        const continuations = await readContinuations(before)
        expect(continuations).toEqual([{ ...startingCursor, after: postIds[1] }])
        await expect(run(startingCursor)).resolves.toMatchObject({ hasMore: true })
        expect(await readContinuations(before)).toEqual(continuations)

        expect(await run(continuations[0]!)).toEqual({ enqueued: 2, hasMore: true })
        expect(await readFixtureJudgements(postIds)).toEqual([expected[0], ...expected.slice(2)])
        const lastPostCursor: BackfillReportJudgementsJobData = {
          ...startingCursor,
          after: postIds[3]!,
        }
        const nextContinuations = await readContinuations(before)
        expect(nextContinuations).toEqual(
          expect.arrayContaining([continuations[0], lastPostCursor]),
        )
        expect(nextContinuations).toHaveLength(2)

        expect(await run({ ...lastPostCursor, target_kind: 'rss_feed_item' })).toEqual({
          enqueued: 0,
          hasMore: false,
        })
        expect(await readContinuations(before)).toHaveLength(2)
      })
    } finally {
      restore()
    }
  })
})

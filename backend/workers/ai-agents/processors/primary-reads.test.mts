import { randomUUID } from 'node:crypto'
import type { Job } from 'glide-mq'
import { describe, expect, it, onTestFinished } from 'vitest'
import type {
  AutoDispatchJudgementJobData,
  AutotaggerRssFeedItemJobData,
} from '@queues/ai-agents/types'
import { autotaggerPaidLimitsConfig } from '@services/autotagger'
import { moderationAiDispatchConfig } from '@services/moderation-ai-config'
import {
  createTestUser,
  insertTestModerationReport,
  insertTestPost,
  insertTestReportJudgement,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { processAutoDispatchJudgement } from './process-auto-dispatch-judgement.mts'
import { processAutotaggerRssFeedItem } from './process-autotagger.mts'

async function judgementJob() {
  const [author, reporter] = await Promise.all([createTestUser(), createTestUser()])
  const postId = await insertTestPost({
    createdById: author.id,
    slug: `primary-read-${randomUUID()}`,
    title: 'Primary read',
    markdown: 'x',
  })
  const reportId = await insertTestModerationReport({
    reporterUserId: reporter.id,
    entityType: 'post',
    entityId: postId,
  })
  const judgementId = await insertTestReportJudgement({
    entityType: 'post',
    entityId: postId,
    triggeringReportId: reportId,
    recommendedAction: 'escalate',
  })
  return {
    data: {
      judgement_id: judgementId,
      entity_type: 'post',
      entity_id: postId,
      community_id: null,
    },
  } as Job<AutoDispatchJudgementJobData>
}

describe('AI agent jobs read their work state from the primary', () => {
  it.each([
    'getJudgementById',
    'getLatestJudgementForEntity',
    'getReportJudgementContextsForEntitiesBatch',
  ])('auto-dispatch: %s', async marker => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(moderationAiDispatchConfig, {
        auto_dispatch_enabled: true,
      }),
    )
    const job = await judgementJob()
    const { pools } = await observeTestPostgresQueryPools(`/* ${marker} */`, () =>
      processAutoDispatchJudgement(job),
    )
    expect(pools).toEqual(['write'])
  })

  it('autotagger: the feed item whose insert enqueued the job', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(autotaggerPaidLimitsConfig, { enabled: true }),
    )
    const job = { data: { rss_feed_item_id: randomUUID() } } as Job<AutotaggerRssFeedItemJobData>
    const { pools } = await observeTestPostgresQueryPools('/* getRssFeedItemSourceState */', () =>
      processAutotaggerRssFeedItem(job),
    )
    expect(pools).toEqual(['write'])
  })
})

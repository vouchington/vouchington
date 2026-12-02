import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
import { listMissingReportJudgementPage } from '@services/moderation-reports/judgement-backfill-page'
import { getModerationReportsWorkLimit } from '@services/moderation-reports/work-limits'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { seedUuidAtTimestamp } from '../seed-data/common.mts'

const SCENARIO = 'moderation-judgement-backfill-continuation-at-cap'
const QUERY = 'listMissingReportJudgementPage'
const FIXTURE_TIME = Date.UTC(2024, 3, 26)

async function seedJudgementBackfillPosts(
  transaction: TransactionQuery,
  ids: readonly string[],
  reporter: string,
  continuationAfter: string,
): Promise<string[]> {
  const { rows } = await transaction<{ id: string }>(
    `/* seedJudgementBackfillPosts */
    WITH seeded_posts AS (
      INSERT INTO posts (
        id, created_by_id, post_type, title, markdown, created_via,
        gemini_embedding_2_content_sha256, llm_moderation_content_sha256
      )
      SELECT target.id, $2::uuid, 'discussion', 'Judgement backfill fixture', 'Body', 'system',
        decode(repeat('00', 32), 'hex'), decode(repeat('00', 32), 'hex')
      FROM unnest($1::uuid[]) target(id) RETURNING id
    ), cases AS (
      INSERT INTO moderation_cases (post_id) SELECT id FROM seeded_posts RETURNING id, post_id
    ), reports AS (
      INSERT INTO moderation_reports (
        created_via, reporter_user_id, post_id, case_id, reason, original_reason,
        reviewed_at, resolution_action
      )
      SELECT 'system', $2::uuid, post_id, id, 'spam', 'spam',
        CASE WHEN outcome.action IS NOT NULL THEN CURRENT_TIMESTAMP END, outcome.action
      FROM cases
      CROSS JOIN (VALUES (NULL::moderation_report_resolution_actions), ('actioned')) outcome(action)
      WHERE outcome.action IS NULL OR post_id > $3::uuid
      RETURNING id, post_id
    )
    SELECT DISTINCT ON (post_id) id FROM reports ORDER BY post_id, id DESC`,
    [ids, reporter, continuationAfter],
  )
  return rows.map(row => row.id)
}

export async function runModerationJudgementBackfillContinuationScenario(): Promise<void> {
  const capacity = getModerationReportsWorkLimit('backfill_batch_size')
  const ids = Array.from({ length: 2 * capacity + 1 }, (_, i) =>
    seedUuidAtTimestamp(FIXTURE_TIME, 41_000_000 + i),
  )
  const after = ids[capacity - 1]!
  const before = seedUuidAtTimestamp(FIXTURE_TIME, 41_000_000 + ids.length)
  try {
    await using transaction = await beginTransaction()
    const { rows } = await transaction<{ id: string }>(
      '/* seedJudgementBackfillReporter */ INSERT INTO users (username) VALUES ($1) RETURNING id',
      [`explain-backfill-${randomUUID()}`],
    )
    const reporterId = rows[0]!.id
    const reportIds = await seedJudgementBackfillPosts(transaction, ids, reporterId, after)
    await transaction(
      '/* analyzeJudgementBackfillContinuation */ ANALYZE moderation_report_clusters, moderation_reports, moderation_report_judgements, posts',
    )
    registerScenarioContract(SCENARIO, {
      crossPartition: {
        posts: 'Each bounded report candidate can reference a post from any month.',
      },
      expectations: [
        { kind: 'usesIndexes', indexes: ['idx_moderation_report_clusters__post_id'], noSort: true },
        {
          kind: 'maxProcessedRows',
          relation: 'moderation_report_clusters',
          // Two outcomes per target. The index walk stops at the first entry of the last target.
          max: 2 * capacity - 1,
        },
        { kind: 'maxProcessedRows', relation: 'moderation_reports', max: 2 * capacity },
        { kind: 'maxProcessedRows', relation: 'posts', max: capacity },
        { kind: 'maxProcessedRows', relation: 'moderation_report_judgements', max: capacity },
      ],
    })
    await runAndCapture(
      SCENARIO,
      async () => {
        const page = await listMissingReportJudgementPage('post', after, before, capacity, {
          query: transaction,
        })
        assert.deepEqual(page, {
          entities: ids.slice(capacity, -1).map((entityId, i) => ({
            entityType: 'post',
            entityId,
            triggeringReportId: reportIds[capacity + i],
          })),
          nextTargetId: ids.at(-2),
        })
      },
      undefined,
      QUERY,
      { exactCapturedNames: [QUERY], transaction },
    )
  } finally {
    await write(
      '/* restoreJudgementBackfillContinuationStats */ ANALYZE moderation_report_clusters, moderation_reports, moderation_report_judgements, posts',
    )
  }
}

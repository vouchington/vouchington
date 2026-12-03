import type { TransactionQuery } from '@data-stores/psql'
import { seedUuid } from './common.mts'

const RERUN_OUTCOME_COHORT_SIZE = 1_000
const RERUN_OUTCOME_BACKGROUND_RUN_COUNT = 100_000
export const RERUN_OUTCOME_SEEDED_RUN_COUNT =
  RERUN_OUTCOME_COHORT_SIZE + RERUN_OUTCOME_BACKGROUND_RUN_COUNT

export async function seedModerationRerunOutcomes(transaction: TransactionQuery): Promise<{
  reportId: string
  appealId: string
}> {
  const { rows: reports } = await transaction<{ id: string; case_id: string }>(
    `/* seedModerationRerunOutcomes:report */
     SELECT id, case_id FROM moderation_reports
     WHERE post_id = $1::uuid AND reporter_user_id = $2::uuid
     ORDER BY id LIMIT 1`,
    [seedUuid(20, '05'), seedUuid(1000, '01')],
  )
  const report = reports[0]
  if (!report?.case_id) throw new Error('Moderation rerun EXPLAIN report was not seeded')

  const { rows: appeals } = await transaction<{ id: string }>(
    `/* seedModerationRerunOutcomes:appeal */
     INSERT INTO moderation_appeals
       (created_via, appellant_user_id, post_id, post_removal_kind, appeal_reason, case_id)
     VALUES ('api', $1::uuid, $2::uuid, 'platform', 'EXPLAIN rerun fixture', $3::uuid)
     RETURNING id`,
    [seedUuid(5000, '01'), seedUuid(20, '05'), report.case_id],
  )
  const appeal = appeals[0]
  if (!appeal) throw new Error('Moderation rerun EXPLAIN appeal was not inserted')
  const { rows: reportRuns } = await transaction<{ id: string }>(
    `/* seedModerationRerunOutcomes:reportRuns */
     INSERT INTO moderation_report_judgement_runs (moderation_report_id)
     SELECT $1::uuid FROM generate_series(1, $2::integer)
     RETURNING id`,
    [report.id, RERUN_OUTCOME_COHORT_SIZE],
  )
  const reportCohortRunIds = reportRuns.map(row => row.id)
  await transaction(
    `/* seedModerationRerunOutcomes:judgements */
     INSERT INTO moderation_report_judgements
       (post_id, case_id, triggering_report_id, run_id, recommended_action,
        public_response, internal_response, model)
     SELECT $1::uuid, $2::uuid, $3::uuid, run.id, 'no_action',
            'EXPLAIN fixture', 'EXPLAIN fixture', 'explain-fixture'
     FROM moderation_report_judgement_runs run
     WHERE run.id = ANY($4::uuid[])`,
    [seedUuid(20, '05'), report.case_id, report.id, reportCohortRunIds],
  )
  await transaction(
    `/* seedModerationRerunOutcomes:completedReportRuns */
     UPDATE moderation_report_judgement_runs SET completed_at = now()
     WHERE id = ANY($1::uuid[])`,
    [reportCohortRunIds],
  )
  await transaction(
    `/* seedModerationRerunOutcomes:appealRuns */
     INSERT INTO moderation_appeal_resolution_runs (moderation_appeal_id)
     SELECT $1::uuid FROM generate_series(1, $2::integer)`,
    [appeal.id, RERUN_OUTCOME_COHORT_SIZE],
  )
  await transaction(
    `/* seedModerationRerunOutcomes:reportBackgroundRuns */
     INSERT INTO moderation_report_judgement_runs (moderation_report_id)
     SELECT $1::uuid FROM generate_series(1, $2::integer)`,
    [report.id, RERUN_OUTCOME_BACKGROUND_RUN_COUNT],
  )
  await transaction(
    `/* seedModerationRerunOutcomes:appealBackgroundRuns */
     INSERT INTO moderation_appeal_resolution_runs (moderation_appeal_id)
     SELECT $1::uuid FROM generate_series(1, $2::integer)`,
    [appeal.id, RERUN_OUTCOME_BACKGROUND_RUN_COUNT],
  )
  await transaction(
    '/* seedModerationRerunOutcomes:analyzeReportRuns */ ANALYZE moderation_report_judgement_runs',
  )
  await transaction(
    '/* seedModerationRerunOutcomes:analyzeAppealRuns */ ANALYZE moderation_appeal_resolution_runs',
  )
  await transaction(
    '/* seedModerationRerunOutcomes:analyzeJudgements */ ANALYZE moderation_report_judgements',
  )
  return {
    reportId: report.id,
    appealId: appeal.id,
  }
}

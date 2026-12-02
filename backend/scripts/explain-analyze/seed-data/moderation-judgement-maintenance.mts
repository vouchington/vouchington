import type { TransactionQuery } from '@data-stores/psql'
import { seedUuidAtTimestamp } from './common.mts'

// Defaults from moderation-reports/work-limits.mts.
export const DISPATCH = 200
export const DECISION_INSTANT = new Date('2024-04-15T12:00:00.000Z')
const EXCLUDED_DISPATCH_TARGETS = 5
const REPORTED_TARGETS = DISPATCH + 1 + EXCLUDED_DISPATCH_TARGETS

export async function seedJudgementMaintenanceFixture(
  transaction: TransactionQuery,
  fixtureTag: string,
) {
  const reporterIds = await seedReporters(transaction, fixtureTag)
  const targetIds = await seedUsers(transaction, fixtureTag)
  await seedReports(transaction, targetIds, reporterIds)
  const dispatchTargets = targetIds.slice(0, DISPATCH + 1)
  const dispatchIds = await seedJudgements(
    transaction,
    dispatchTargets,
    targetIds,
    fixtureTag,
    reporterIds[0]!,
  )
  return { dispatchTargets, dispatchIds }
}

async function seedUsers(transaction: TransactionQuery, tag: string): Promise<string[]> {
  const { rows } = await transaction<{ id: string; username: string }>(
    `/* seedJudgementMaintenanceUsers */
    INSERT INTO users (username, deleted_at)
    SELECT $1 || '-' || lpad(n::text, 4, '0'),
      CASE WHEN n = $3 THEN CURRENT_TIMESTAMP END
    FROM generate_series(1, $2::int) n RETURNING id, username`,
    [tag, REPORTED_TARGETS, REPORTED_TARGETS],
  )
  return rows.toSorted((a, b) => a.username.localeCompare(b.username)).map(row => row.id)
}

async function seedReporters(transaction: TransactionQuery, tag: string): Promise<string[]> {
  const { rows } = await transaction<{ id: string }>(
    `/* seedJudgementMaintenanceReporters */
    INSERT INTO users (username) VALUES ($1 || '-reporter-1'), ($1 || '-reporter-2')
    RETURNING id`,
    [tag],
  )
  return rows.map(row => row.id)
}

async function seedReports(
  transaction: TransactionQuery,
  targetIds: string[],
  reporterIds: string[],
) {
  await transaction(
    `/* seedJudgementMaintenanceReports */
    WITH cases AS (
      INSERT INTO moderation_cases (reported_user_id)
      SELECT id FROM unnest($1::uuid[]) target(id) RETURNING id, reported_user_id
    )
    INSERT INTO moderation_reports (created_via, reporter_user_id, reported_user_id, case_id, reason, original_reason)
    SELECT 'system', reporters.id, cases.reported_user_id, cases.id, 'spam', 'spam'
    FROM cases CROSS JOIN unnest($2::uuid[]) reporters(id)`,
    [targetIds, reporterIds],
  )
}

async function seedJudgements(
  transaction: TransactionQuery,
  dispatchTargets: string[],
  targetIds: string[],
  fixtureTag: string,
  rerunById: string,
): Promise<string[]> {
  const now = DECISION_INSTANT.getTime()
  const dispatchIds = dispatchTargets.map((_, index) =>
    seedUuidAtTimestamp(now - 15 * 60000, index),
  )
  const excludedIds = [45 * 60000, 60000, 15 * 60000, 15 * 60000].map((age, index) =>
    seedUuidAtTimestamp(now - age, DISPATCH + 1 + index),
  )
  const ineligibleIds = Array.from({ length: 2 * DISPATCH }, (_, index) =>
    seedUuidAtTimestamp(now - 16 * 60000, index),
  )
  // This domain runs independently. Older undispatched rows give the planner a
  // realistic reason to use the partial index and its judgement ID bounds.
  const olderIds = Array.from({ length: 20 * DISPATCH }, (_, index) =>
    seedUuidAtTimestamp(now - 60 * 60000, index),
  )
  const judgementTargets = [
    ...dispatchTargets,
    ...targetIds.slice(-EXCLUDED_DISPATCH_TARGETS, -1),
    ...ineligibleIds.map((_, index) => dispatchTargets[index % dispatchTargets.length]!),
    ...olderIds.map((_, index) => dispatchTargets[index % dispatchTargets.length]!),
  ]
  await transaction(
    `/* seedJudgementMaintenanceJudgements */
    INSERT INTO moderation_report_judgements
      (id, reported_user_id, recommended_action, public_response, internal_response, model, dispatched_at, rerun_by_id)
    SELECT input.id, input.target, 'no_action', 'EXPLAIN', 'EXPLAIN', $3,
       CASE WHEN input.n = $4 + 3 OR (input.n BETWEEN $4 + 5 AND $6 AND input.n % 2 = 0)
        THEN CURRENT_TIMESTAMP END,
       CASE WHEN input.n = $4 + 4 OR (input.n BETWEEN $4 + 5 AND $6 AND input.n % 2 = 1)
        THEN $5::uuid END
    FROM unnest($1::uuid[], $2::uuid[]) WITH ORDINALITY input(id, target, n)`,
    [
      [...dispatchIds, ...excludedIds, ...ineligibleIds, ...olderIds],
      judgementTargets,
      fixtureTag,
      dispatchIds.length,
      rerunById,
      dispatchIds.length + excludedIds.length + ineligibleIds.length,
    ],
  )
  return dispatchIds
}

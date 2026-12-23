import { read } from '@data-stores/psql'
import { GENERATED_FINITE_VALUES, type FiniteValue } from '@data-stores/psql/finite-values/index'
import { getMinUuidv7ForDate } from '@vouchington/uuid-v7'
import sql from 'sql-template-strings'
import type { ClassifierRunHealthScope } from './health-unrequested.mts'
import { CLASSIFIER_TERMINAL_WINDOW_MS } from './health-thresholds.mts'

/**
 * Runs of one classifier reserved inside the window, by how they ended. `failed` is keyed by the
 * terminal failure kind (`client-unavailable` is the terminal for a disabled provider switch or a
 * missing API key) and omits kinds that did not occur. The window is by reservation time, because
 * the run `id` is the only indexed time.
 */
export type ClassifierTerminalCounts = {
  completed: number
  superseded: number
  incomplete: number
  failed: Record<string, number>
  failedTotal: number
}

type OutcomeRow = {
  failure_kind: FiniteValue<'classifier_run_terminal_failure_kinds'> | null
  total: number
  completed: number
  superseded: number
  incomplete: number
}

export async function readClassifierTerminalCounts(
  classifier: string,
  now: Date,
  scope: ClassifierRunHealthScope = {},
): Promise<ClassifierTerminalCounts> {
  const since = getMinUuidv7ForDate(new Date(now.getTime() - CLASSIFIER_TERMINAL_WINDOW_MS))
  // Replica lag delays this alarm by at most one reconcile tick and never hides a run that is
  // already terminal on the writer.
  const statement = sql`/* readClassifierTerminalCounts */
    SELECT run.terminal_failure_kind AS failure_kind, count(*)::int AS total,
      count(*) FILTER (WHERE run.completed_at IS NOT NULL)::int AS completed,
      count(*) FILTER (WHERE run.completed_at IS NULL AND run.superseded_at IS NOT NULL)::int AS superseded,
      count(*) FILTER (WHERE run.completed_at IS NULL AND run.superseded_at IS NULL)::int AS incomplete
    FROM classifier_runs run
    WHERE run.classifier_id = (SELECT id FROM classifiers WHERE slug = ${classifier})
      AND run.id >= ${since}`
  if (scope.runIds !== undefined)
    statement.append(sql`
      AND run.id = ANY(${scope.runIds}::uuid[])`)
  if (scope.postIds !== undefined || scope.rssFeedItemIds !== undefined)
    statement.append(sql`
      AND (run.post_id = ANY(${scope.postIds ?? []}::uuid[])
        OR run.rss_feed_item_id = ANY(${scope.rssFeedItemIds ?? []}::uuid[]))`)
  statement.append(sql`
    GROUP BY run.terminal_failure_kind
    -- One group per enum value plus the NULL group for runs without a failure.
    LIMIT ${GENERATED_FINITE_VALUES.classifier_run_terminal_failure_kinds.length + 1}
  `)
  const { rows } = await read<OutcomeRow>(statement)
  const counts: ClassifierTerminalCounts = {
    completed: 0,
    superseded: 0,
    incomplete: 0,
    failed: {},
    failedTotal: 0,
  }
  for (const row of rows) {
    if (row.failure_kind !== null) {
      counts.failed[row.failure_kind] = row.total
      counts.failedTotal += row.total
    } else {
      counts.completed = row.completed
      counts.superseded = row.superseded
      counts.incomplete = row.incomplete
    }
  }
  return counts
}

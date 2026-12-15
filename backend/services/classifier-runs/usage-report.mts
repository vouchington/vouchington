import { getClassifierRunsWorkLimit } from './work-limits.mts'
import { read } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@vouchington/uuid-v7'
import sql from 'sql-template-strings'
import { assertClassifierUsageWindow, readClassifierRunUsage } from './usage-report-runs.mts'
import {
  summarizeClassifierContentVersions,
  summarizeClassifierEfficiency,
} from './usage-report-efficiency.mts'
import { summarizeClassifierUsage } from './usage-report-summary.mts'
import type { ClassifierUsageReport, ClassifierUsageWindow } from './usage-report-types.mts'

/**
 * Cross-workspace read boundary: `backend/scripts/classifier-call-efficiency.mts` runs it
 * against an environment for the Epic C KPI check (C10, #223).
 *
 * The one cost, latency and fan-out report for every fixed classifier: one row per run reserved in
 * the window, with the ledger usage attributed to it, the same rows summed per classifier, prompt
 * version and scope, and per content version, with each classifier's calls per content version.
 * It reuses the ai-usage ledger and adds no second metrics path.
 */
export async function readClassifierUsageReport(
  window: ClassifierUsageWindow,
): Promise<ClassifierUsageReport> {
  const runs = await readClassifierRunUsage(window)
  const contentVersions = summarizeClassifierContentVersions(runs)
  return {
    window,
    runs,
    groups: summarizeClassifierUsage(runs),
    contentVersions,
    efficiency: summarizeClassifierEfficiency(contentVersions),
    requests: await readClassifierRequestCounts(window),
    classifiers: await readClassifiersActiveDuring(window),
  }
}

/**
 * Exclude generators because their usage ledger entries have no classifier request or run.
 * The classifiers whose active interval overlaps the window, so one that saw no request and no run
 * still shows in the report, wherever the window lies. The lifecycle is retained and only moves
 * forward (activated once, then deactivated once), so a classifier that was retired since, or
 * activated only after the window, is judged by its state during it and not by its state today.
 */
async function readClassifiersActiveDuring(
  window: ClassifierUsageWindow,
  slugs: string[] = [],
  limit = getClassifierRunsWorkLimit('discovery_page_size'),
): Promise<string[]> {
  // The unique slug orders the catalogue and supplies an exclusive cursor for each page.
  const after = slugs.at(-1) ?? null
  // The report tolerates replica lag because it summarizes a closed time window.
  const { rows } = await read<{ slug: string }>(sql`/* readClassifiersActiveDuring */
    SELECT slug FROM classifiers
    WHERE activated_at IS NOT NULL
      AND primitive <> 'generate'
      AND activated_at < ${window.to}
      AND COALESCE(LEAST(deactivated_at, deleted_at), 'infinity'::timestamptz) > ${window.from}
      AND (${after}::text IS NULL OR slug > ${after})
    ORDER BY slug
    LIMIT ${limit}
  `)
  for (const row of rows) slugs.push(row.slug)
  if (rows.length < limit) return slugs
  return readClassifiersActiveDuring(window, slugs, limit)
}

type RequestCountRow = { classifier: string; total: number }

async function readClassifierRequestCounts(
  window: ClassifierUsageWindow,
  counts: RequestCountRow[] = [],
  limit = getClassifierRunsWorkLimit('discovery_page_size'),
): Promise<Record<string, number>> {
  assertClassifierUsageWindow(window)
  // Page the unique slugs after aggregation so each total covers the entire window.
  const after = counts.at(-1)?.classifier ?? null
  // The report tolerates replica lag because it summarizes a closed time window.
  const { rows } = await read<RequestCountRow>(sql`/* readClassifierRequestCounts */
    SELECT classifier.slug AS classifier, count(*)::int AS total
    FROM classifier_run_requests request
    JOIN classifiers classifier ON classifier.id = request.classifier_id
    WHERE request.id >= ${getMinUuidv7ForDate(window.from)}
      AND request.id < ${getMinUuidv7ForDate(window.to)}
      AND (${after}::text IS NULL OR classifier.slug > ${after})
    GROUP BY classifier.slug
    ORDER BY classifier.slug
    LIMIT ${limit}
  `)
  counts.push(...rows)
  if (rows.length === limit) return readClassifierRequestCounts(window, counts, limit)
  return Object.fromEntries(counts.map(row => [row.classifier, row.total]))
}

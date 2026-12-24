import { resolve } from 'node:path'
import { extractExecutedPostgresSql } from 'no-mistakes'
import { LEADING_QUERY_ANNOTATION_PATTERN } from '@vouchington/postgres'
import { EXPLAIN_SCENARIO_MANIFEST } from '../backend/scripts/explain-analyze/scenario-manifest.mts'
import {
  formatCoverageReport,
  type CoverageReport,
  type UnclassifiedStatement,
  type UncoveredRead,
} from './explain-coverage-format.mts'
import { matchesCapturedSql } from './explain-coverage-sql.mts'
import {
  latestResultsPath,
  readCompletedExplainResults,
  trackedRuntimeSources,
  type CapturedResult,
  type Source,
} from './explain-coverage-files.mts'

type SqlFact = Extract<Awaited<ReturnType<typeof extractExecutedPostgresSql>>, unknown[]>[number]

export function stripPlanCacheMode(name: string): string {
  return name.replace(/:(?:force_custom_plan|force_generic_plan)$/, '')
}

/** Reads whose composed SQL hides the verb and that a transaction or `write()` runs. */
export const NAMED_READS: ReadonlySet<string> = new Set([
  'getAnonymousPostRowsByAnyBatch',
  'listReviewSuccessionCandidateIds',
  'listReviewSuccessionCandidates',
  'readCopyrightCasePurgeParties',
  'selectRssFeedItemNotificationRecipientPage',
  'selectTerritorialStaffClaimants',
  'stageImagePlacementDeliveryRecordPage',
])

/** Identifies one statement across extraction passes, which return equal facts for equal calls. */
function factKey(fact: SqlFact): string {
  return JSON.stringify(fact)
}

function groupForFile(fileName: string): string {
  const parts = fileName.split('/')
  return parts.slice(1, 3).join('/')
}

export function buildCoverageReport(
  facts: readonly SqlFact[],
  results: readonly CapturedResult[],
  readExecutorKeys: ReadonlySet<string> = new Set(),
): CoverageReport {
  const captures = new Map<string, CapturedResult[]>()
  for (const result of results) {
    const annotation = result.query_text.match(LEADING_QUERY_ANNOTATION_PATTERN)?.[1]?.trim()
    if (!annotation) continue
    const name = stripPlanCacheMode(result.name)
    if (name !== annotation && !name.startsWith(`${annotation}:`)) continue
    const existing = captures.get(annotation) ?? []
    existing.push(result)
    captures.set(annotation, existing)
  }
  let annotatedStatements = 0
  let reads = 0
  let coveredReads = 0
  const uncoveredReads: UncoveredRead[] = []
  const ambiguousReads: UncoveredRead[] = []
  const unclassifiedStatements: UnclassifiedStatement[] = []

  for (const fact of facts) {
    const annotation = fact.annotation
    const entry = {
      name: annotation ?? '(annotation unavailable)',
      fileName: fact.fileName,
      line: fact.line,
      group: groupForFile(fact.fileName),
    }
    if (!annotation) {
      if (fact.incompleteReason)
        unclassifiedStatements.push({ ...entry, reason: fact.incompleteReason })
      continue
    }
    annotatedStatements++
    const matchingCaptures = captures.get(annotation) ?? []
    // Composed SQL can hide its verb. `read()` only runs reads, and a captured plan needs review.
    // Complete statements with unknown access are SAVEPOINT, SET and similar, never reads.
    const isHiddenRead =
      fact.access === 'unknown' &&
      !fact.complete &&
      (NAMED_READS.has(annotation) ||
        readExecutorKeys.has(factKey(fact)) ||
        matchingCaptures.length > 0)
    if (fact.access !== 'read' && !isHiddenRead) {
      const reason =
        fact.incompleteReason ??
        (fact.access === 'unknown' && !fact.complete ? 'unknown-access' : null)
      if (reason) unclassifiedStatements.push({ ...entry, reason })
      continue
    }
    reads++
    const exactMatch =
      fact.complete &&
      matchingCaptures.some(result =>
        matchesCapturedSql(fact.sqlText, annotation, result.query_text),
      )
    if (matchingCaptures.length > 0 && exactMatch) {
      coveredReads++
      continue
    }
    const destination =
      matchingCaptures.length > 0 && !fact.complete ? ambiguousReads : uncoveredReads
    destination.push(entry)
  }

  return {
    annotatedStatements,
    reads,
    coveredReads,
    uncoveredReads,
    ambiguousReads,
    unclassifiedStatements,
  }
}

/** Every executed statement, and the keys of those that `read()` runs. */
async function extractCoverageFacts(
  sources: Source[],
): Promise<{ facts: SqlFact[]; readExecutorKeys: Set<string> }> {
  const cursorNames = ['createAsyncGeneratorFromCursor']
  const internalSources = sources.filter(source =>
    source.fileName.startsWith('backend/data-stores/psql/'),
  )
  const readPasses = Promise.all(
    [
      { sources, importSpecifier: '@data-stores/psql', executorNames: ['read'] },
      { sources: internalSources, importSpecifier: './clients.mts', executorNames: ['read'] },
    ].map(options => extractExecutedPostgresSql(options)),
  )
  const passes = await Promise.all(
    [
      {
        sources,
        importSpecifier: '@data-stores/psql',
        executorNames: ['query', 'read', 'write', ...cursorNames],
        executorFactoryNames: ['beginTransaction', 'beginBoundedTransaction'],
        executorTypeNames: ['TransactionQuery', 'QueryExecutor', 'OwnedTransaction', 'PoolClient'],
      },
      { sources, importSpecifier: '@data-stores/psql/cursors', executorNames: cursorNames },
      {
        sources: internalSources,
        importSpecifier: './clients.mts',
        executorNames: ['query', 'read', 'write'],
      },
    ].map(options => extractExecutedPostgresSql(options)),
  )
  // Passes can find the same callsite; retain one copy of each source fact.
  const unique = new Map<string, SqlFact>()
  for (const fact of passes.flat()) unique.set(factKey(fact), fact)
  const readExecutorKeys = new Set((await readPasses).flat().map(factKey))
  return { facts: [...unique.values()], readExecutorKeys }
}

export async function reportCoverage(
  sources: Source[],
  resultsPath: string,
  expectedScenarioIds: readonly string[] = EXPLAIN_SCENARIO_MANIFEST,
): Promise<CoverageReport> {
  const results = await readCompletedExplainResults(resultsPath, expectedScenarioIds)
  const { facts, readExecutorKeys } = await extractCoverageFacts(sources)
  return buildCoverageReport(facts, results, readExecutorKeys)
}

if (import.meta.main) {
  try {
    const pathArg = process.argv[2] === '--' ? process.argv[3] : process.argv[2]
    const resultsPath = pathArg ? resolve(pathArg) : latestResultsPath()
    console.log(formatCoverageReport(await reportCoverage(trackedRuntimeSources(), resultsPath)))
  } catch (err) {
    console.error(err)
    process.exitCode = 1
  }
}

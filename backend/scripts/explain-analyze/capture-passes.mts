import {
  type ExplainPlanCacheMode,
  type ExplainResult,
  getExplainResultIdentity,
  getLargeTableSeqScanRelations,
  hasLaunchedParallelWorkers,
} from '@vouchington/explain-plan'
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { write, type TransactionQuery } from '@data-stores/psql'
import { explainAnalyze } from '@voucha/test-helpers/explain-analyze'
import { assertRequiredPlanShape } from './plan-gates.mts'
import { getScenarioContract } from './plan-expectations.mts'
import { PLAN_ANALYSIS_OPTIONS } from './plan-analysis-options.mts'
import { getResampleRelations, SEQ_SCAN_BASELINE } from './seq-scan-baseline.mts'
import { costWithoutSeqScan, forcedSeqScan, type ProbedExplainResult } from './seq-scan-ties.mts'

export type BeforeExplain = (input: {
  text: string
  values: readonly unknown[]
  planCacheMode: ExplainPlanCacheMode
}) => Promise<void>

export type Capture = {
  name: string
  text: string
  values: readonly unknown[]
  scenarioId: string
  beforeExplain?: BeforeExplain
  captureIndex: number
  planCacheMode: ExplainPlanCacheMode
  localSettings?: Readonly<Record<string, string>>
  setupSql?: string
  transaction?: TransactionQuery
}

const repeatedResults: ExplainResult[] = []
const seedPlanDiagnosticScenarios = new Set([
  'recommended-topics',
  'rss-feed-item-feed-related-posts',
  'topic-metrics-batch',
  'topic-search-text',
])

const resample = { statements: 0, milliseconds: 0 }

function explainCaptured(
  input: Capture,
  options: { localSettings?: Readonly<Record<string, string>>; planOnly?: boolean } = {},
) {
  const { name, text, values, localSettings, setupSql, planCacheMode, transaction } = input
  const captureOptions = { localSettings, setupSql, planCacheMode, transaction, ...options }
  return explainAnalyze(name, text, values, captureOptions)
}

// The paired captures share one database, so they cannot show that a sequential scan is a coin
// flip across databases. Price the same statement without sequential scans, plan only, so the
// gate can tell a near-tie from a missing index (see seq-scan-ties.mts).
async function probeSeqScanAlternative(input: Capture, result: ProbedExplainResult) {
  const scannedRelations = getLargeTableSeqScanRelations(result, PLAN_ANALYSIS_OPTIONS)
  await probeBaselinedScans(input, result, scannedRelations)
  if (scannedRelations.length === 0) return
  const probe = await explainCaptured(input, {
    localSettings: { ...input.localSettings, enable_seqscan: 'off' },
    planOnly: true,
  })
  result.no_seq_scan_total_cost = costWithoutSeqScan(probe.plan, scannedRelations)
}

// The mirror image: a baselined scan the planner skipped this run may only have lost a coin flip.
// Plan the statement plan-only with every index path disabled; a forced scan priced within
// SEQ_SCAN_TIE_RATIO of the chosen plan keeps the stale entry advisory.
async function probeBaselinedScans(
  input: Capture,
  result: ProbedExplainResult,
  scannedRelations: readonly string[],
) {
  const baselined = (SEQ_SCAN_BASELINE[getExplainResultIdentity(result)] ?? []).filter(
    relation => !scannedRelations.includes(relation),
  )
  if (baselined.length === 0) return
  const forced = await explainCaptured(input, {
    localSettings: {
      ...input.localSettings,
      enable_indexscan: 'off',
      enable_bitmapscan: 'off',
      enable_indexonlyscan: 'off',
    },
    planOnly: true,
  })
  const scans = Object.fromEntries(
    baselined.flatMap(relation => {
      const scan = forcedSeqScan(forced.plan, relation)
      return scan ? [[relation, scan]] : []
    }),
  )
  if (Object.keys(scans).length > 0) result.forced_seq_scans = scans
}

async function capturePlan(input: Capture, pass: 1 | 2): Promise<ExplainResult> {
  const contract = getScenarioContract(input.scenarioId)
  if (seedPlanDiagnosticScenarios.has(input.scenarioId)) {
    const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')
    console.log(
      'EXPLAIN seed input:',
      JSON.stringify({
        scenarioId: input.scenarioId,
        name: input.name,
        captureIndex: input.captureIndex,
        planCacheMode: input.planCacheMode,
        pass,
        sqlSha256: sha256(input.text),
        valuesSha256: sha256(
          JSON.stringify(input.values, (_, value: unknown) =>
            typeof value === 'bigint' ? `bigint:${value}` : value,
          ),
        ),
      }),
    )
  }
  if (contract.walCaptureCondition === 'cold') {
    // Run the preparation before the checkpoint. The previous capture's rolled-back statement
    // leaves hint-bit work on the pages it touched; if that work runs after the checkpoint,
    // any concurrent reader on the shared database can consume the first-change full-page
    // images (checksums log hint bits) before the measured statement does.
    await input.beforeExplain?.(input)
    // Include full-page images from the first changes to pages after a checkpoint in the measured
    // capture. Repeat for every mode/pass so the WAL gate sees the cold condition each time.
    await write('/* explainWalCaptureCheckpoint */ CHECKPOINT')
  } else {
    await input.beforeExplain?.(input)
  }
  const result = await explainCaptured(input)
  if (contract.expectations.some(expectation => expectation.kind === 'maxFunctionCalls')) {
    // Keep the plan capture and its shape gates on the caller's settings. PostgreSQL's
    // transaction-local function counters omit calls in parallel worker backends.
    const serial = await explainCaptured(input, {
      localSettings: { ...input.localSettings, max_parallel_workers_per_gather: '0' },
    })
    if (hasLaunchedParallelWorkers(serial.plan))
      throw new Error(`${input.name} launched parallel workers during serial function-call capture`)
    result.function_calls = serial.function_calls
    result.function_calls_serial = true
  }
  result.scenario_id = input.scenarioId
  result.capture_index = input.captureIndex
  await probeSeqScanAlternative(input, result)
  return result
}

export async function captureScenarioTwice(
  inputs: readonly Capture[],
  collectFirst: (result: ExplainResult) => void,
): Promise<readonly ExplainResult[]> {
  const firstResults: ExplainResult[] = []
  const secondResults: ExplainResult[] = []
  for (const input of inputs) {
    const result = await capturePlan(input, 1)
    collectFirst(result)
    firstResults.push(result)
    console.log(
      `  [${input.name}] exec=${result.execution_time_ms.toFixed(1)}ms plan=${result.planning_time_ms.toFixed(1)}ms`,
    )
  }

  // Each EXPLAIN rolls back its transaction. The service callback and fixture cleanup run before
  // the pair of passes. A scenario's beforeExplain hook can commit setup before each capture.
  const relations = getResampleRelations(firstResults)
  // Both sources only name parents from the fixed large-table registry (at most 22).
  if (relations.length > 0) {
    const names = relations.map(relation => `"${relation.replaceAll('"', '""')}"`).join(', ')
    const startedAt = performance.now()
    const analyze = inputs[0]?.transaction ?? write
    await analyze(`/* explainSeqScanStability */ ANALYZE ${names}`)
    resample.statements += 1
    resample.milliseconds += performance.now() - startedAt
  }

  for (const input of inputs) {
    const result = await capturePlan(input, 2)
    repeatedResults.push(result)
    secondResults.push(result)
    assertRequiredPlanShape(result)
  }
  return secondResults
}

export function writeSecondPassResults(firstPath: string, completedScenarioIds: readonly string[]) {
  const secondPath = firstPath.replace(/\/results-([^/]+)\.json$/, '/repeat-$1.json')
  if (secondPath === firstPath) throw new Error('Unexpected first EXPLAIN result path')
  writeFileSync(
    secondPath,
    JSON.stringify({ results: repeatedResults, completedScenarioIds }, null, 2),
  )
  console.log(`Repeated EXPLAIN results written to: ${secondPath}`)
  console.log(
    `Between-pass ANALYZE: ${resample.statements} statements, ${(resample.milliseconds / 1000).toFixed(1)}s`,
  )
}

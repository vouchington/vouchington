import {
  type ExplainPlanCacheMode,
  type ExplainResult,
  hasLaunchedParallelWorkers,
} from '@vouchington/explain-plan'
import { createHash } from 'node:crypto'
import { write, type TransactionQuery } from '@data-stores/psql'
import { explainAnalyze } from '@voucha/test-helpers/explain-analyze'
import { assertAnalyzablePlan, assertRequiredPlanShape } from './plan-gates.mts'
import { reportPlanAdvisory } from './plan-advisory.mts'
import { MissingStatisticsError, reportGatedTableSample } from './statistics-sample-guard.mts'
import { getScenarioContract, type ScenarioPlanContract } from './plan-expectations.mts'
import {
  getResampleRelations,
  SEQ_SCAN_BASELINE,
  type SeqScanBaseline,
} from './seq-scan-baseline.mts'
import { probeSeqScanAlternative } from './capture-scan-probes.mts'
import { repeatedResults } from './capture-results.mts'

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

const seedPlanDiagnosticScenarios = new Set([
  'recommended-topics',
  'rss-feed-item-feed-related-posts',
  'topic-metrics-batch',
  'topic-search-text',
])

const resample = { statements: 0, milliseconds: 0 }

function explainCaptured(
  input: Capture,
  options: { localSettings?: Readonly<Record<string, string>> } = {},
) {
  const { name, text, values, localSettings, setupSql, planCacheMode, transaction } = input
  const captureOptions = { localSettings, setupSql, planCacheMode, transaction, ...options }
  return explainAnalyze(name, text, values, captureOptions)
}

export async function capturePlan(
  input: Capture,
  pass: 1 | 2,
  { contract, baseline }: { contract: ScenarioPlanContract; baseline: SeqScanBaseline } = {
    contract: getScenarioContract(input.scenarioId),
    baseline: SEQ_SCAN_BASELINE,
  },
): Promise<ExplainResult> {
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
  await input.beforeExplain?.(input)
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
  try {
    await reportGatedTableSample(result, contract, input.transaction)
  } catch (err) {
    if (!(err instanceof MissingStatisticsError)) throw err
    console.error(`EXPLAIN advisory: ${err.message}`)
  }
  await probeSeqScanAlternative(input, result, baseline)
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

  // A capture inside a fixture transaction rolls back to its savepoint. Resample on the
  // fixture connection so ANALYZE sees the same uncommitted rows as both passes.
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
    const nodes = assertAnalyzablePlan(result)
    reportPlanAdvisory(() => assertRequiredPlanShape(result, nodes))
  }
  return secondResults
}

export function reportResampling() {
  console.log(
    `Between-pass ANALYZE: ${resample.statements} statements, ${(resample.milliseconds / 1000).toFixed(1)}s`,
  )
}

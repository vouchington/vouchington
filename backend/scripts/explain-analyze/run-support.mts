import {
  createPlanCapture,
  type ExplainPlanCacheMode,
  type ExplainResult,
} from '@vouchington/explain-plan'
import '@backend/service-registrations'
import {
  enableQueryCapture,
  disableQueryCapture,
  getCapturedQueries,
  clearCapturedQueries,
  extractQueryName,
} from '@voucha/test-helpers/explain-analyze'
import { captureNamedRawPoolQueries, selectCapturedSetupSql } from './raw-pool-query-capture.mts'
import type { PrivateUser } from '@services/users/types'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  assertAnalyzablePlan,
  assertRequiredPlanShape,
  assertScenarioFunctionCalls,
} from './plan-gates.mts'
import { reportPlanAdvisory } from './plan-advisory.mts'
import { ensureScenarioContract } from './plan-expectations.mts'
import { seedUuid } from './seed-data/common.mts'
import type { TransactionQuery } from '@data-stores/psql'
import { withSeedAnchorClock } from './seed-clock.mts'
import { continuingAfterFailure } from './scenario-failures.mts'
import { writePairedResults } from './paired-results.mts'
import { fixtureTransaction } from './run-scenarios/rollback-fixture.mts'
import { withScenarioSavepoint } from './run-scenarios/rollback-capture.mts'
import { results, repeatedResults, completedScenarioIds } from './capture-results.mts'
import type { BeforeExplain } from './capture-input.mts'
import { captureScenarioTwice, reportResampling } from './capture-passes.mts'

export const SEED_PREFIX = '019e0000'
export const OUTPUT_DIR = join(import.meta.dirname, 'output')

export const seedUser = {
  __entity_type: 'user' as const,
  id: `${SEED_PREFIX}-0100-7000-8000-000000000000`,
  username: 'seeduser0',
  roles: [] as readonly string[],
} as PrivateUser

export const heavyFollowUser = {
  __entity_type: 'user' as const,
  id: `${SEED_PREFIX}-0100-7000-8000-000000000001`,
  username: 'seeduser1',
  roles: [] as readonly string[],
} as PrivateUser

// Posts carry per-day timestamps (seed-data/common.mts); this names a seeded post's id.
export const seedPostId = seedUuid(0, '05')
export const seedTopicId = `${SEED_PREFIX}-0400-7000-8000-000000000000`
export const seedParentTopicId = `${SEED_PREFIX}-0400-7000-8000-0000000001f4`
export const seedHostnameIds = [
  `${SEED_PREFIX}-0200-7000-8000-000000000000`,
  `${SEED_PREFIX}-0200-7000-8000-000000000001`,
  `${SEED_PREFIX}-0200-7000-8000-000000000002`,
]

function collectPlan(result: ExplainResult): void {
  results.push(result)
  const nodes = assertAnalyzablePlan(result)
  reportPlanAdvisory(() => assertRequiredPlanShape(result, nodes))
}

export function getResults(): readonly ExplainResult[] {
  return results
}

function assertCapturedQueries(
  label: string,
  captured: readonly { text: string; values: readonly unknown[] }[],
): void {
  if (captured.length === 0) {
    throw new Error(`${label} captured no queries`)
  }
}

export function getCompletedScenarioIds(): readonly string[] {
  return completedScenarioIds
}

export function getExplainPlanCacheModes(): ExplainPlanCacheMode[] {
  const mode = process.env.EXPLAIN_PLAN_CACHE_MODE
  if (mode === undefined || mode === '' || mode === 'compare')
    return ['force_custom_plan', 'force_generic_plan']
  if (mode === 'auto' || mode === 'force_custom_plan' || mode === 'force_generic_plan')
    return [mode]
  throw new Error(`Invalid EXPLAIN_PLAN_CACHE_MODE: "${mode}"`)
}

export function prepareOutputDir(outputDir = OUTPUT_DIR) {
  mkdirSync(outputDir, { recursive: true })
}

async function captureScenario(
  label: string,
  fn: () => Promise<unknown>,
  nameSuffix?: string,
  captureQueryName?: string | readonly string[],
  explainOptions: {
    localSettings?: Readonly<Record<string, string>>
    afterCapture?: () => Promise<void>
    exactCapturedNames?: readonly string[]
    decisionInstant?: Date
    beforeExplain?: BeforeExplain
    useWallClock?: boolean
    setupQueryNames?: readonly string[]
    expectedSetupQueryCount?: number
    captureRawPoolQueryNames?: readonly string[]
    transaction?: TransactionQuery
  } = {},
): Promise<void> {
  ensureScenarioContract(label)
  console.log(`Running: ${label}`)
  clearCapturedQueries()
  enableQueryCapture()
  const restoreRawPool = explainOptions.captureRawPoolQueryNames
    ? captureNamedRawPoolQueries(explainOptions.captureRawPoolQueryNames)
    : undefined

  try {
    // Expiring authorization artifacts compare application time with PostgreSQL wall time.
    if (explainOptions.useWallClock) await fn()
    else await withSeedAnchorClock(fn, explainOptions.decisionInstant?.getTime())
  } finally {
    restoreRawPool?.()
    disableQueryCapture()
  }

  const allCaptured = getCapturedQueries()
  if (
    explainOptions.exactCapturedNames &&
    JSON.stringify(allCaptured.map(query => extractQueryName(query.text))) !==
      JSON.stringify(explainOptions.exactCapturedNames)
  )
    throw new Error(`${label} did not capture exactly the expected operation statements`)
  await explainOptions.afterCapture?.()
  const selectedNames = typeof captureQueryName === 'string' ? [captureQueryName] : captureQueryName
  const captured = selectedNames
    ? allCaptured.filter(query => selectedNames.includes(extractQueryName(query.text) ?? ''))
    : allCaptured
  console.log(
    `  Captured ${captured.length}${captureQueryName ? `/${allCaptured.length} ${selectedNames?.join(',') ?? ''} queries` : ' queries'}`,
  )
  assertCapturedQueries(label, captured)
  const setupSql = selectCapturedSetupSql(
    label,
    allCaptured,
    explainOptions.setupQueryNames,
    explainOptions.expectedSetupQueryCount,
  )

  const modes = getExplainPlanCacheModes()
  const inputs = captured.flatMap((cq, captureIndex) => {
    const baseName = extractQueryName(cq.text) ?? label
    return modes.map(planCacheMode => {
      const suffixes = [nameSuffix, planCacheMode === 'auto' ? undefined : planCacheMode].filter(
        Boolean,
      )
      return {
        name: suffixes.length > 0 ? `${baseName}:${suffixes.join(':')}` : baseName,
        text: cq.text,
        values: cq.values,
        scenarioId: label,
        captureIndex,
        planCacheMode,
        beforeExplain: explainOptions.beforeExplain,
        localSettings: explainOptions.localSettings,
        setupSql,
        transaction: explainOptions.transaction,
      }
    })
  })
  const secondResults = await captureScenarioTwice(inputs, collectPlan)
  assertScenarioFunctionCalls(label, results)
  assertScenarioFunctionCalls(label, secondResults)
  completedScenarioIds.push(label)
}

export async function writeResults(outputDir = OUTPUT_DIR) {
  const capture = createPlanCapture({ passes: [results, repeatedResults], completedScenarioIds })
  const outputPath = await writePairedResults(outputDir, capture)
  reportResampling()
  console.log(`\nResults written to: ${outputPath}`)
  console.log(`Total queries explained: ${results.length}`)
}

// A failing scenario is recorded and later scenarios still run (scenario-failures.mts).
export const runAndCapture = continuingAfterFailure<Parameters<typeof captureScenario>>(
  (label, fn, suffix, queryName, options) => {
    const transaction = options?.transaction ?? fixtureTransaction.getStore()
    const settings = transaction ? { ...options, transaction } : options
    return withScenarioSavepoint(transaction, () =>
      captureScenario(label, fn, suffix, queryName, settings),
    )
  },
)

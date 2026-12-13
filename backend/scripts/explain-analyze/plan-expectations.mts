import type { ExplainPlanCacheMode } from '@vouchington/explain-plan'
import { EXPLAIN_SCENARIO_MANIFEST } from './scenario-manifest.mts'
import { SEEDED_ROWS_BY_RELATION } from './plan-seeded-rows.mts'
import { isKnownCustomPlanCheck } from './plan-custom-checks.mts'

export type PlanExpectation =
  | {
      kind: 'maxProcessedRows'
      relation: string
      max: number
      captureIndex?: number
      /** A stricter cap for a measured plan mode. The shared cap still applies. */
      maxByPlanCacheMode?: Readonly<Partial<Record<ExplainPlanCacheMode, number>>>
    }
  | { kind: 'maxBitmapIndexRows'; max: number; captureIndex?: number }
  /** Satisfies the sample guard only alongside a relation-wide maxProcessedRows cap. */
  | {
      kind: 'boundedIndexRead'
      relation: string
      index: string
      alternateIndex?: string
      deleteByUuidPage?: string
      /** Each input to Merge Append seeks past this scalar key under its own Limit. */
      mergedPage?: { after: string; branches: number }
      keys: readonly string[]
      /** A nonunique prefix needs a direct Limit and, for later pages, an indexed seek. */
      page?: 'first' | { after: readonly [string, ...string[]] }
    }
  | ({
      kind: 'maxInputRows'
      max: number
      captureIndex?: number
    } & (
      | {
          nodeType: 'Sort'
          sortKey?: { column: string; mode: 'include' | 'exclude' }
          /** Count only Sorts on the walk, not those inside a SubPlan or InitPlan child. */
          ignoreSubplanSorts?: boolean
        }
      | { nodeType: 'Function Scan' | 'WindowAgg' }
    ))
  | {
      kind: 'usesIndexes'
      indexes: readonly string[]
      /** The listed indexes are equivalent access paths: using any one satisfies the gate. */
      anyOf?: boolean
      /** Cap processed rows across scans of the listed indexes, including repeated probes. */
      maxRows?: number
      queryContains?: string
      /**
       * Reject an explicit Sort that sorts more than `maxSortedRows` rows (its measured input,
       * per Sort node, wherever it sits in the plan). A Sort of a few rows costs nothing; a Sort
       * over an unbounded set is the failure this gate exists for.
       */
      noSort?: boolean
      /** Overrides DEFAULT_MAX_SORTED_ROWS; requires `maxSortedRowsReason`. */
      maxSortedRows?: number
      maxSortedRowsReason?: string
    }
  | { kind: 'queryBinds'; token: string; queryContains?: string }
  | { kind: 'noSeqScan'; relation: string; queryContains?: string }
  | { kind: 'forbidCorrelatedAggregates' }
  | { kind: 'singleLeaf'; parent: string; key?: string }
  | { kind: 'maxPartitionLeaves'; parent: string; max: number; captureIndex?: number }
  | { kind: 'maxFunctionCalls'; function: string; max: number; captureIndex?: number }
  | { kind: 'custom'; name: string }

/** Strict default for noSort: rows one Sort node may sort, about one page. */
export const DEFAULT_MAX_SORTED_ROWS = 50

export interface ScenarioPlanContract {
  expectations: readonly PlanExpectation[]
  /** Preserve an indexed access-path requirement even with a smaller setup corpus. */
  forbidSequentialScans?: readonly string[]
  /** A negative-match probe can prove that indexed candidates skip a large nonmatching seed. */
  allowEmptyResult?: boolean
  /** Seeded rows in each unbounded relation that this scenario reads. */
  seededRows?: Readonly<Record<string, number>>
  /** An intentional multi-leaf read requires a concrete reason. */
  crossPartition?: Readonly<Record<string, string>>
}

// These default fixtures previously exceeded the generic sequential-scan threshold. A scenario
// declaring its own smaller cohort retains its own policy instead of inheriting this requirement.
const INDEXED_SETUP_FIXTURES = ['agent_moderations', 'copyright_notice_evidence_artifacts']

const known = new Set<string>(EXPLAIN_SCENARIO_MANIFEST)
const registered = new Map<string, ScenarioPlanContract>()

export function registerScenarioContract(id: string, contract: ScenarioPlanContract): void {
  if (!known.has(id)) throw new Error(`Unknown EXPLAIN scenario: ${id}`)
  if (registered.has(id)) throw new Error(`Duplicate plan contract for ${id}`)
  assertExpectationKinds(id, contract)
  for (const [parent, reason] of Object.entries(contract.crossPartition ?? {}))
    if (reason.trim() === '') throw new Error(`${id} needs a crossPartition reason for ${parent}`)
  registered.set(id, {
    ...contract,
    forbidSequentialScans: [
      ...INDEXED_SETUP_FIXTURES.filter(relation => contract.seededRows?.[relation] === undefined),
      ...(contract.forbidSequentialScans ?? []),
    ],
    seededRows: { ...SEEDED_ROWS_BY_RELATION, ...contract.seededRows },
  })
}

export function ensureScenarioContract(id: string): void {
  if (!registered.has(id)) registerScenarioContract(id, { expectations: [] })
}

export function getScenarioContract(id: string): ScenarioPlanContract {
  if (!known.has(id)) throw new Error(`Unknown EXPLAIN scenario: ${id}`)
  return (
    registered.get(id) ?? {
      expectations: [],
      forbidSequentialScans: INDEXED_SETUP_FIXTURES,
      seededRows: SEEDED_ROWS_BY_RELATION,
    }
  )
}

/** Run after capture so a stale registration cannot silently stop guarding a query. */
export function assertPlanRegistry(
  capturedIds: readonly string[],
  /** Optional subset of scenario ids to check when verifying a scoped run. */
  scopeIds?: readonly string[],
): void {
  const captured = new Set(capturedIds)
  const scope = scopeIds && new Set(scopeIds)
  for (const [id, contract] of registered) {
    if (scope && !scope.has(id)) continue
    assertExpectationKinds(id, contract)
    if (!captured.has(id)) throw new Error(`Registered scenario ${id} has no captured result`)
  }
  for (const id of captured) if (!known.has(id)) throw new Error(`Unknown EXPLAIN scenario: ${id}`)
}

function assertExpectationKinds(id: string, contract: ScenarioPlanContract): void {
  const relationCaps = new Set(
    contract.expectations.flatMap(expectation =>
      expectation.kind === 'maxProcessedRows' && expectation.captureIndex === undefined
        ? [expectation.relation]
        : [],
    ),
  )
  const kinds = new Set([
    'maxProcessedRows',
    'boundedIndexRead',
    'maxBitmapIndexRows',
    'maxInputRows',
    'usesIndexes',
    'queryBinds',
    'noSeqScan',
    'forbidCorrelatedAggregates',
    'singleLeaf',
    'maxPartitionLeaves',
    'maxFunctionCalls',
    'custom',
  ])
  for (const expectation of contract.expectations)
    if (!kinds.has(expectation.kind))
      throw new Error(`Unknown plan expectation kind: ${expectation.kind} in ${id}`)
    else if (
      expectation.kind === 'boundedIndexRead' &&
      (!expectation.index.trim() ||
        expectation.keys.length === 0 ||
        expectation.keys.some(key => !/^[a-z_][a-z0-9_]*$/.test(key)) ||
        !relationCaps.has(expectation.relation))
    )
      throw new Error(
        `${id} needs a named index, lookup keys and an unscoped maxProcessedRows cap for ${expectation.relation}`,
      )
    else if (expectation.kind === 'custom' && !isKnownCustomPlanCheck(expectation.name))
      throw new Error(`Unknown custom plan check: ${expectation.name} in ${id}`)
    else if (
      expectation.kind === 'usesIndexes' &&
      expectation.maxRows !== undefined &&
      (!Number.isSafeInteger(expectation.maxRows) || expectation.maxRows < 0)
    )
      throw new Error(`${id} needs a non-negative integer maxRows`)
    else if (
      expectation.kind === 'usesIndexes' &&
      expectation.maxSortedRows !== undefined &&
      (!expectation.noSort ||
        !Number.isSafeInteger(expectation.maxSortedRows) ||
        expectation.maxSortedRows < 0 ||
        !expectation.maxSortedRowsReason?.trim())
    )
      throw new Error(
        `${id} needs noSort, a non-negative integer maxSortedRows and a maxSortedRowsReason`,
      )
    else if (expectation.kind === 'noSeqScan' && expectation.relation.trim() === '')
      throw new Error(`${id} needs a relation for noSeqScan`)
    else if (
      expectation.kind === 'maxFunctionCalls' &&
      (expectation.function.trim() === '' ||
        !Number.isSafeInteger(expectation.max) ||
        expectation.max < 0)
    )
      throw new Error(`${id} needs a nonempty function and a nonnegative call cap`)
}

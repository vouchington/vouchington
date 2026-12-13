import { collectPlanNodes, type ExplainResult, processedRows } from '@vouchington/explain-plan'
import { initSqlAst, parseSql } from 'vouchington-tooling/sql-ast'
import { baseRelationName } from '../plan-nodes.mts'

await initSqlAst()

type SqlNode = NonNullable<NonNullable<ReturnType<typeof parseSql>['stmts']>[number]['stmt']>

function requiresDistanceCutoff(filter: string): boolean {
  try {
    // Parse EXPLAIN labels as opaque values and prefix ANY as a function so its argument
    // stays grouped and cannot establish a cutoff.
    const predicate = filter
      .replaceAll(
        /(?:EXISTS)?\((?:hashed )?(?:SubPlan|InitPlan) \d+\)(?:\.col\d+)?/g,
        '(plan_value)',
      )
      .replaceAll('(ANY (', '(plan_any(')
    const statements = parseSql(`SELECT WHERE ${predicate}`).stmts
    const stmt = statements?.[0]?.stmt
    return (
      statements?.length === 1 &&
      !!stmt &&
      'SelectStmt' in stmt &&
      impliesCutoff(stmt.SelectStmt.whereClause)
    )
  } catch {
    return false
  }
}

function binaryOperator(node: SqlNode | undefined, operator: string) {
  const expr = node && 'A_Expr' in node ? node.A_Expr : undefined
  const name = expr?.name?.[0]
  return expr?.kind === 'AEXPR_OP' &&
    expr.name?.length === 1 &&
    name &&
    'String' in name &&
    name.String.sval === operator
    ? expr
    : undefined
}

function impliesCutoff(node: SqlNode | undefined): boolean {
  if (!node) return false
  if ('BoolExpr' in node) {
    const { args, boolop } = node.BoolExpr
    if (!args?.length) return false
    if (boolop === 'AND_EXPR') return args.some(impliesCutoff)
    return boolop === 'OR_EXPR' && args.every(impliesCutoff)
  }

  const comparison = binaryOperator(node, '<')
  const distance = binaryOperator(comparison?.lexpr, '<=>')
  const column = distance?.lexpr
  const field = column && 'ColumnRef' in column ? column.ColumnRef.fields?.at(-1) : undefined
  if (!field || !('String' in field) || field.String.sval !== 'gemini_embedding_2_embedding')
    return false

  const bound = comparison?.rexpr
  const value = bound && 'TypeCast' in bound ? bound.TypeCast.arg : bound
  return !!value && ('ParamRef' in value || 'A_Const' in value)
}

export function assertBoundedSemanticNearestPlan(
  result: ExplainResult,
  options: {
    scenarioId: string
    relation: string
    limit: number
    maxProcessed?: number
    lateral?: boolean
    requireDistanceFilter?: boolean
  },
): void {
  if (result.scenario_id !== options.scenarioId) return
  const maxProcessed = options.maxProcessed ?? options.limit
  const nodes = collectPlanNodes(result.plan)
  const candidate = nodes.find(node => node['Subplan Name'] === 'CTE semantic_nearest')
  const candidateNodes = candidate ? collectPlanNodes(candidate) : []
  const limitNode = options.lateral
    ? candidateNodes.find(node => node['Node Type'] === 'Limit')
    : candidate?.['Node Type'] === 'Limit'
      ? candidate
      : undefined
  if (
    !candidate ||
    !limitNode ||
    Number(candidate['Actual Rows']) > options.limit ||
    Number(limitNode['Actual Rows']) > options.limit
  ) {
    throw new Error(`${result.name} must materialize a bounded semantic_nearest prefix`)
  }
  const orderedVectorScans = collectPlanNodes(limitNode).filter(
    node =>
      node['Node Type'] === 'Index Scan' &&
      typeof node['Index Name'] === 'string' &&
      node['Index Name'].includes('gemini_embedding_2_embedding') &&
      typeof node['Order By'] === 'string' &&
      node['Order By'].includes('gemini_embedding_2_embedding') &&
      node['Order By'].includes('<=>'),
  )
  if (orderedVectorScans.length === 0) {
    throw new Error(
      `${result.name} (${result.plan_cache_mode ?? 'auto'}) must use the HNSW embedding index inside semantic_nearest`,
    )
  }
  if (
    options.requireDistanceFilter &&
    orderedVectorScans.some(
      node => typeof node.Filter !== 'string' || !requiresDistanceCutoff(node.Filter),
    )
  ) {
    throw new Error(`${result.name} must apply the distance cutoff below the candidate Limit`)
  }
  const unboundedScan = nodes.some(
    node =>
      baseRelationName(node) === options.relation &&
      ['Seq Scan', 'Bitmap Heap Scan'].includes(String(node['Node Type'])),
  )
  if (unboundedScan) {
    throw new Error(
      `${result.name} must not fall back to a seq or bitmap scan on ${options.relation}`,
    )
  }
  const processed = nodes
    .filter(node => baseRelationName(node) === options.relation)
    .reduce((sum, node) => sum + processedRows(node), 0)
  if (processed > maxProcessed) {
    throw new Error(
      `${result.name} processed ${processed} rows from ${options.relation}; expected at most ${maxProcessed}`,
    )
  }
}

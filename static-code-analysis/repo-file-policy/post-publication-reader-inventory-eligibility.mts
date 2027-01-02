import type {
  PostgresSqlQuery,
  PostgresSqlQueryColumn,
  PostgresSqlQueryRelation,
} from 'no-mistakes'

export const eligibilityView = 'view_public_post_eligibility'

export function protectedReader(
  query: PostgresSqlQuery,
  source: PostgresSqlQueryRelation,
  sql: Buffer,
): boolean {
  return query.equalities.some(eq => {
    if (!eq.context.mandatory || eq.context.underNot) return false
    const [row, eligible] =
      eq.left?.relationId === source.id ? [eq.left, eq.right] : [eq.right, eq.left]
    if (row?.relationId !== source.id || !qualifiedColumn(row, 'id')) return false
    if (!eligible || !qualifiedColumn(eligible, 'post_id')) return false
    const view = query.relations.find(r => r.id === eligible.relationId)
    if (
      view?.kind !== 'table' ||
      view.scopeId !== eq.scopeId ||
      view.name?.parts.at(-1)?.identity !== eligibilityView
    )
      return false

    const filteringJoin =
      eq.clause === 'joinOn' &&
      query.joins.some(join => join.id === eq.joinId && join.kind === 'inner')
    const filtersRows = eq.clause === 'where' || filteringJoin
    if (source.scopeId === eq.scopeId) return filtersRows

    // An EXISTS in a projection or a disjunction cannot filter the outer reader.
    return (
      filtersRows &&
      query.scopes.some(scope => {
        if (scope.id !== eq.scopeId || scope.clause !== 'where' || !scope.span) return false
        // no-mistakes does not distinguish aggregate EXISTS yet (#10347).
        // Only admit the complete landing-page predicate, ignoring indentation.
        const text = sql.subarray(scope.span.start.offset, scope.span.end.offset).toString()
        return (
          text
            .split('\n')
            .map(line => line.trim())
            .join(' ') ===
          'SELECT 1 FROM view_public_post_eligibility eligibility WHERE eligibility.post_id = p.id'
        )
      }) &&
      query.exists.some(
        predicate =>
          predicate.scopeId === source.scopeId &&
          predicate.subqueryScopeId === eq.scopeId &&
          predicate.context.mandatory &&
          predicate.effectiveNegated === false,
      )
    )
  })
}

function qualifiedColumn(column: PostgresSqlQueryColumn, name: string): boolean {
  return column.name.parts.length === 2 && column.name.parts[1]?.identity === name
}

type ReaderCall = { annotation: string | null; line: number; sqlText: string | null }
type ReaderVariant = {
  kind: string
  start: number
  sqlText: string | null
  condition?: { parameter: string; declarationStart: number; value: boolean }
}

/** Identify the one execution allowed to read the landing-page owner's private posts. */
export function landingPageOwnerCall(
  fileName: string,
  calls: readonly ReaderCall[],
  sqlOutputs: readonly ReaderVariant[],
): ReaderCall | undefined {
  if (fileName !== 'backend/services/my/landing-pages/item-lookups.mts') return undefined
  const reviews = calls.filter(call => call.annotation === 'getReviewsByIds')
  const variants = sqlOutputs.filter(
    output => output.kind === 'executed' && reviews.some(call => call.sqlText === output.sqlText),
  )
  const owner = variants.find(output => output.condition?.value === false)
  const visible = variants.find(output => output.condition?.value === true)
  const hasOwnerBranch =
    reviews.length === 2 &&
    reviews[0]!.line === reviews[1]!.line &&
    variants.length === 2 &&
    owner?.condition?.parameter === 'publicOnly' &&
    visible?.condition?.parameter === 'publicOnly' &&
    owner.condition.declarationStart === visible.condition.declarationStart &&
    owner.start === visible.start &&
    owner.sqlText !== visible.sqlText
  return hasOwnerBranch ? reviews.find(call => call.sqlText === owner.sqlText) : undefined
}

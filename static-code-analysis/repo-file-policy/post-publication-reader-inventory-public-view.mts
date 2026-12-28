import { parsePostgresSql, type PostgresSqlQuery, type PostgresSqlQueryRelation } from 'no-mistakes'
import { extractStaticSqlTemplateQuasis } from './post-publication-reader-inventory-source.mts'
import {
  eligibilityView,
  protectedReader,
} from './post-publication-reader-inventory-eligibility.mts'

export async function composesPublicEligibilityView(content: string): Promise<boolean> {
  let inputs
  try {
    inputs = extractStaticSqlTemplateQuasis(content).map(sql => ({ sql }))
  } catch {
    return false
  }
  if (!inputs.length) return false

  const reports = await parsePostgresSql(inputs)
  let found = false
  for (const [index, report] of reports.entries()) {
    const sql = Buffer.from(inputs[index]!.sql)
    if (report.diagnostics.length) return false
    for (const statement of report.statements) {
      if (statement.kind !== 'select') return false
      const query = statement.query
      if (!query.complete || query.ctes.some(cte => cte.cyclic)) return false
      const scopes = new Map(query.scopes.map(scope => [scope.id, scope]))
      for (const relation of query.relations) {
        if (relation.kind !== 'table') continue
        if (!isReader(query, relation, scopes)) continue
        const name = relation.name?.parts.at(-1)?.identity
        if (name === eligibilityView) found = true
        if (name !== 'posts') continue
        if (!protectedReader(query, relation, sql)) return false
        found = true
      }
    }
  }
  return found
}

function isReader(
  query: PostgresSqlQuery,
  relation: PostgresSqlQueryRelation,
  scopes: ReadonlyMap<number, PostgresSqlQuery['scopes'][number]>,
): boolean {
  // Modifying CTEs run even if unreferenced. Exclude only the write target.
  const write = query.nestedStatements.find(item => item.queryScopeId === relation.scopeId)
  // INSERT inputs have their own query scopes. Only the target shares the write scope.
  if (write?.kind === 'insert') return false
  if (write?.kind === 'delete') return !write.delete.targetRelationIds.includes(relation.id)
  if (write?.kind === 'update') return !write.update.targetRelationIds.includes(relation.id)
  if (write?.kind === 'merge') return !write.merge.targetRelationIds.includes(relation.id)

  let scope = scopes.get(relation.scopeId)
  while (scope) {
    const id = scope.cteDefinitionId
    if (id !== null) {
      if (query.nestedStatements.some(item => item.cteId === id)) return true
      if (!query.ctes.some(cte => cte.id === id && cte.used)) return false
    }
    const parent = scope.parentScopeId
    scope = parent === null ? undefined : scopes.get(parent)
  }
  return true
}

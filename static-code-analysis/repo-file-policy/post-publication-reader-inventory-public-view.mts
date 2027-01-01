import {
  extractExecutedPostgresSql,
  parsePostgresSql,
  type PostgresSqlQuery,
  type PostgresSqlQueryRelation,
} from 'no-mistakes'
import {
  POST_RELATION_OPTIONS,
  readerExecutors,
} from './post-publication-reader-inventory-config.mts'
import { extractStaticSqlTemplateQuasis } from './post-publication-reader-inventory-source.mts'
import {
  eligibilityView,
  protectedReader,
} from './post-publication-reader-inventory-eligibility.mts'

const missingEligibility = 'must compose view_public_post_eligibility'
const unreadableSql = 'has SQL that could not be analyzed for public post eligibility'

export async function publicViewError(
  fileName: string,
  content: string,
): Promise<string | undefined> {
  let inputs
  try {
    inputs = extractStaticSqlTemplateQuasis(content).map(sql => ({ sql }))
  } catch {
    return unreadableSql
  }
  // Keep the source check for returned and exported templates. It can miss fragments
  // appended through variables, so also check the SQL that reaches the executor.
  const { statements: calls, sqlOutputs } = await extractExecutedPostgresSql({
    sources: [{ fileName, source: content }],
    importSpecifier: POST_RELATION_OPTIONS.importSpecifier,
    executorNames: readerExecutors,
    trustedSqlTags: POST_RELATION_OPTIONS.sqlTags,
    sqlOutputs: {},
  })
  const sourceCount = inputs.length
  for (const call of calls) {
    if (!call.sqlText || (!call.complete && !call.onlyValuePlaceholders)) return unreadableSql
    inputs.push({ sql: call.sqlText })
  }
  // Only the owner variant of this one lookup may read an unfiltered post.
  const reviews = calls.filter(call => call.annotation === 'getReviewsByIds')
  const variants = sqlOutputs.filter(
    output => output.kind === 'executed' && reviews.some(call => call.sqlText === output.sqlText),
  )
  const owner = variants.find(output => output.condition?.value === false)
  const visible = variants.find(output => output.condition?.value === true)
  let unfilteredReadAvailable =
    fileName === 'backend/services/my/landing-pages/item-lookups.mts' &&
    reviews.length === 2 &&
    reviews[0]!.line === reviews[1]!.line &&
    variants.length === 2 &&
    owner?.condition?.parameter === 'publicOnly' &&
    visible?.condition?.parameter === 'publicOnly' &&
    owner.condition.declarationStart === visible.condition.declarationStart &&
    owner.start === visible.start &&
    owner.sqlText !== visible.sqlText
  if (!inputs.length) return missingEligibility

  const reports = await parsePostgresSql(inputs)
  let found = false
  for (const [index, report] of reports.entries()) {
    const sql = Buffer.from(inputs[index]!.sql)
    if (report.diagnostics.length) return unreadableSql
    for (const statement of report.statements) {
      if (statement.kind !== 'select')
        return 'must use only SELECT statements at the top level of a public-view reader'
      const query = statement.query
      if (!query.complete || query.ctes.some(cte => cte.cyclic)) return unreadableSql
      const scopes = new Map(query.scopes.map(scope => [scope.id, scope]))
      for (const relation of query.relations) {
        if (relation.kind !== 'table') continue
        if (!isReader(query, relation, scopes)) continue
        const name = relation.name?.parts.at(-1)?.identity
        if (name === eligibilityView) found = true
        if (name !== 'posts' && name !== 'view_posts') continue
        if (!protectedReader(query, relation, sql)) {
          const call = calls[index - sourceCount]
          if (
            !unfilteredReadAvailable ||
            name !== 'posts' ||
            call?.annotation !== 'getReviewsByIds' ||
            call.sqlText !== owner?.sqlText
          )
            return missingEligibility
          unfilteredReadAvailable = false
          continue
        }
        found = true
      }
    }
  }
  return found ? undefined : missingEligibility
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

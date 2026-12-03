import type { SchemaSnapshot } from '@vouchington/postgres/pg-schema-snapshot'
import type { DeclaredConfig } from 'no-mistakes'

type ViewRule = {
  rule: string
  options?: { relations?: { table: string }[] }
}

export function checkViewRequiredPredicates(
  schema: Pick<SchemaSnapshot, 'views'>,
  config: DeclaredConfig,
): string[] {
  const rules = (config.rules ?? []) as ViewRule[]
  const relations = rules.find(
    rule =>
      rule.rule === 'postgres-required-predicates' &&
      rule.options?.relations?.some(
        relation => relation.table === 'view_publicly_projected_image_placements',
      ),
  )?.options?.relations
  if (!relations) return ['::error::view lookup predicate rule is missing']

  const expected = new Set<string>()
  for (const [name, view] of Object.entries(schema.views)) {
    // The previous catalog keyed views by quote_ident(). Keep its unquoted view scope.
    if (/^view_[a-z0-9_]*$/.test(name) && !view.materialized) expected.add(name)
  }
  const configured = new Set(relations.map(relation => relation.table))
  const errors: string[] = []
  for (const name of expected) {
    if (!configured.has(name)) errors.push(`::error::missing view lookup predicate for ${name}`)
  }
  for (const name of configured) {
    if (!expected.has(name)) errors.push(`::error::stale view lookup predicate for ${name}`)
  }
  if (configured.size !== relations.length)
    errors.push('::error::duplicate view lookup predicate configuration')
  return errors
}

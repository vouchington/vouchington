// The scenario bounds the array input. Generic plans show a bind, custom plans a
// typed array literal. An array taken from another row has no such guarantee.
const ARRAY_LOOKUP = String.raw`ANY\s*\((?:\$\d+|'\{\}'::\w+\[\])\)`
const SCALAR_LOOKUP = String.raw`\$\d+|''(?:::\w+)?|\d+|\w+\.\w+|\(InitPlan \d+\)\.col\d+`
const LOOKUP_TERM = new RegExp(
  String.raw`^\(*(?:\w+\.)?(\w+)\s*=\s*(?:${ARRAY_LOOKUP}|${SCALAR_LOOKUP})\)*$`,
  'u',
)

export function constrainsKeys(condition: unknown, keys: readonly string[]): boolean {
  if (typeof condition !== 'string') return false
  // Hide literal contents before looking for conjunctions or column names.
  const terms = condition
    .replace(/'(?:[^']|'')*'/gu, literal =>
      literal.startsWith("'{") && literal.endsWith("}'") ? "'{}'" : "''",
    )
    .split(/\s+AND\s+/u)
  if (terms.some(term => /\bOR\b/u.test(term))) return false
  const constrained = new Set(terms.map(term => LOOKUP_TERM.exec(term)?.[1]))
  return keys.every(key => constrained.has(key))
}

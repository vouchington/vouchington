// The scenario bounds the array input. Generic plans show a bind, custom plans a
// typed array literal. An array taken from another row has no such guarantee.
const ARRAY_LOOKUP = String.raw`ANY\s*\((?:\$\d+|'\{\}'::\w+\[\])\)`
const SCALAR_LOOKUP = String.raw`\$\d+|''(?:::\w+)?|\d+|(?:"\w+"|\w+)\.\w+|\(InitPlan \d+\)\.col\d+`
const LOOKUP_TERM = new RegExp(
  String.raw`^\(*(?:\w+\.)?(\w+)\s*=\s*(?:${ARRAY_LOOKUP}|${SCALAR_LOOKUP})\)*$`,
  'u',
)

function splitAndTerms(condition: unknown): string[] | null {
  if (typeof condition !== 'string') return null
  // Hide literal contents before looking for conjunctions or column names.
  const terms = condition
    .replace(/'(?:[^']|'')*'/gu, literal =>
      literal.startsWith("'{") && literal.endsWith("}'") ? "'{}'" : "''",
    )
    .split(/\s+AND\s+/u)
  if (terms.some(term => /\bOR\b/u.test(term))) return null
  return terms
}

export function constrainsKeys(condition: unknown, keys: readonly string[]): boolean {
  const terms = splitAndTerms(condition)
  if (!terms) return false
  const constrained = new Set(terms.map(term => LOOKUP_TERM.exec(term)?.[1]))
  return keys.every(key => constrained.has(key))
}

export function constrainsBound(
  condition: unknown,
  key: string,
  operator: '>' | '<' | '<=',
): boolean {
  const terms = splitAndTerms(condition)
  if (!terms) return false
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  const pattern = new RegExp(String.raw`^\(*(?:\w+\.)?${escaped}\s*${operator}\s*`, 'u')
  return terms.some(term => pattern.test(term))
}

export function extractAnyInitPlan(condition: unknown, key: string): string | null {
  const terms = splitAndTerms(condition)
  if (!terms) return null
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  const pattern = new RegExp(
    String.raw`^\(*(?:\w+\.)?${escaped}\s*=\s*ANY\s*\(\((InitPlan \d+)\)\.col1\)\)*$`,
    'u',
  )
  for (const term of terms) {
    const match = pattern.exec(term)
    if (match?.[1]) return match[1]
  }
  return null
}

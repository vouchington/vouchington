import type { ExplainDomain } from './explain-shards.mts'
import { CAPACITY_FIXTURES } from './run-capacity-audit-scenarios.mts'
import { RETENTION_FIXTURES } from './run-ordered-scenarios-after-retention.mts'
import { PUBLICATION_FIXTURES } from './run-ordered-scenarios-publication-topics.mts'
import { SEARCH_FIXTURES } from './run-ordered-scenarios-search-entities.mts'

type Fixture = { name: string; run: () => Promise<void>; expected: readonly string[] }
const byDomain: Partial<Record<ExplainDomain, readonly Fixture[]>> = {
  'publication-topics': PUBLICATION_FIXTURES,
  'search-entities': SEARCH_FIXTURES,
  'after-retention': RETENTION_FIXTURES,
  'capacity-audit': CAPACITY_FIXTURES,
}
export const isolatedFixtures = Object.values(byDomain).flat()
export function fixturesForDomains(domains: readonly ExplainDomain[]) {
  return domains.flatMap(domain => byDomain[domain] ?? [])
}

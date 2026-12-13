import { UPLOAD_FIXTURES } from './run-ordered-scenarios-uploads-reports.mts'
import { INBOX_FIXTURES } from './run-ordered-scenarios-after-notifications.mts'
import { FEED_FIXTURES } from './run-ordered-scenarios-feeds-follows.mts'
import { INGESTION_FIXTURES } from './run-ordered-scenarios-ingestion-crawl.mts'
import type { ExplainDomain } from './explain-shards.mts'
import { CAPACITY_FIXTURES } from './run-capacity-audit-scenarios.mts'
import { RETENTION_FIXTURES } from './run-ordered-scenarios-after-retention.mts'
import { PUBLICATION_FIXTURES } from './run-ordered-scenarios-publication-topics.mts'
import { SEARCH_FIXTURES } from './run-ordered-scenarios-search-entities.mts'

type Fixture = { name: string; run: () => Promise<void>; expected: readonly string[] }
const byDomain: Partial<Record<ExplainDomain, readonly Fixture[]>> = {
  // Run the selective crawler probes before the URL and dispatch fixtures add crawl states.
  'search-entities': SEARCH_FIXTURES,
  'publication-topics': PUBLICATION_FIXTURES,
  'after-retention': RETENTION_FIXTURES,
  'capacity-audit': CAPACITY_FIXTURES,
  'ingestion-crawl': INGESTION_FIXTURES,
  'feeds-follows': FEED_FIXTURES,
  'after-notifications': INBOX_FIXTURES,
  'uploads-reports': UPLOAD_FIXTURES,
}
export const isolatedFixtures = Object.values(byDomain).flat()
export function fixturesForDomains(domains: readonly ExplainDomain[]) {
  const selected = new Set<string>(domains)
  return Object.entries(byDomain).flatMap(([domain, fixtures]) =>
    selected.has(domain) ? fixtures : [],
  )
}

import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { ORDINARY_EXPLAIN_SHARDS, ORDINARY_SHARD_DOMAINS } from './explain-shards.mts'

// The shared worker can have registrations from plan-gate tests. Read the registry and
// import the domains from the same fresh module graph to test import-time registration.
vi.resetModules()
const { fixturesForDomains, isolatedFixtures } = await import('./isolated-fixtures.mts')
const { DOMAIN_SCENARIO_IDS } = await import('./domain-scenario-ids.mts')
const { assertPlanRegistry } = await import('./plan-expectations.mts')
const { EXPLAIN_DOMAINS, parseExplainDomain } = await import('./run-ordered-scenarios.mts')

describe('domain shard layout', () => {
  it('assigns each isolated capture to a unique child in its manifest domain', () => {
    const domains = Object.values(ORDINARY_SHARD_DOMAINS).flat()
    const scheduled = fixturesForDomains(domains)
    expect(scheduled.length).toBeGreaterThan(0)
    expect(scheduled).toHaveLength(isolatedFixtures.length)
    expect(scheduled).toEqual(expect.arrayContaining(isolatedFixtures))
    const names = isolatedFixtures.map(fixture => fixture.name)
    expect(new Set(names).size).toBe(names.length)
    const ids = isolatedFixtures.flatMap(fixture => fixture.expected)
    expect(new Set(ids).size).toBe(ids.length)
    for (const domain of domains) {
      for (const fixture of fixturesForDomains([domain])) {
        expect(DOMAIN_SCENARIO_IDS[domain]).toEqual(expect.arrayContaining([...fixture.expected]))
        expect(EXPLAIN_DOMAINS[domain]).not.toContain(fixture.run)
      }
    }
  })

  it('samples waits outside the seed database exactly in the shards that copy it', () => {
    const sampler = readFileSync(
      new URL('../../../.github/workflows/explain-analyze-pg-waits.sh', import.meta.url),
      'utf8',
    )
    const seedSampled = /^\s*(\S+)\)\n\s*sampling_url="\$DATABASE_URL"/m
      .exec(sampler)?.[1]
      ?.split('|')
    const withoutCopy = ORDINARY_EXPLAIN_SHARDS.filter(
      shard => fixturesForDomains(ORDINARY_SHARD_DOMAINS[shard]).length === 0,
    )
    expect(seedSampled?.toSorted()).toEqual([...withoutCopy, 'partition', 'hn-scale'].toSorted())
  })

  it('runs crawler probes before fixtures that add crawl states regardless of domain order', () => {
    const names = fixturesForDomains([
      'uploads-reports',
      'feeds-follows',
      'ingestion-crawl',
      'search-entities',
    ]).map(fixture => fixture.name)
    expect(names).toContain('crawler-refresh')
    for (const name of ['crawl-dispatch', 'top-url-ranking', 'story-projection']) {
      expect(names.indexOf(name)).toBeGreaterThan(names.indexOf('crawler-refresh'))
    }
  })

  it('assigns every registered domain to one scheduled job', () => {
    expect(Object.values(ORDINARY_SHARD_DOMAINS).flat().toSorted()).toEqual(
      Object.keys(EXPLAIN_DOMAINS).toSorted(),
    )
  })

  it('gives each domain a nonempty runner list and lets it run alone', () => {
    for (const [domain, runners] of Object.entries(EXPLAIN_DOMAINS)) {
      expect(runners.length).toBeGreaterThan(0)
      for (const runner of runners) expect(runner).toBeTypeOf('function')
      expect(parseExplainDomain(domain)).toBe(domain)
    }
    expect(parseExplainDomain(undefined)).toBeUndefined()
    expect(parseExplainDomain('')).toBeUndefined()
    expect(() => parseExplainDomain('unknown-domain')).toThrow('Invalid EXPLAIN_DOMAIN')
  })

  it('keeps every scenario runner in at most one domain so domains only share idempotent seed helpers', () => {
    const scenarioOwners = new Map<string, string[]>()
    for (const [domain, runners] of Object.entries(EXPLAIN_DOMAINS)) {
      const seenInDomain = new Set<string>()
      for (const runner of runners) {
        expect(seenInDomain.has(runner.name)).toBe(false)
        seenInDomain.add(runner.name)
        if (runner.name.startsWith('run'))
          scenarioOwners.set(runner.name, [...(scenarioOwners.get(runner.name) ?? []), domain])
      }
    }
    const duplicated = [...scenarioOwners].filter(([, owners]) => owners.length > 1)
    expect(duplicated).toEqual([])
  })

  it('forbids import-time registerScenarioContract calls so any domain file can run alone', () => {
    expect(() => assertPlanRegistry([])).not.toThrow()
  })
})

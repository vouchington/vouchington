import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ORDINARY_EXPLAIN_SHARDS, parseExplainDomain } from './explain-shards.mts'
import { assertPlanRegistry } from './plan-expectations.mts'
import { EXPLAIN_DOMAINS, getOrderedRunners } from './run-ordered-scenarios.mts'

const EXPLAIN_DIR = import.meta.dirname
const DOMAIN_FILE_PREFIX = 'run-ordered-scenarios-'
const DOMAIN_FILE_SUFFIX = '.mts'

describe('domain shard layout', () => {
  it('maps every domain file to one scheduled job', () => {
    const domainFiles = readdirSync(EXPLAIN_DIR)
      .filter(file => file.startsWith(DOMAIN_FILE_PREFIX) && file.endsWith(DOMAIN_FILE_SUFFIX))
      .map(file => file.slice(DOMAIN_FILE_PREFIX.length, -DOMAIN_FILE_SUFFIX.length))
      .toSorted()
    expect(domainFiles).toEqual(
      ORDINARY_EXPLAIN_SHARDS.filter(name => name !== 'capacity-audit').toSorted(),
    )
    expect([...ORDINARY_EXPLAIN_SHARDS].toSorted()).toEqual(Object.keys(EXPLAIN_DOMAINS).toSorted())
  })

  it('gives each domain a nonempty runner list and runs every domain once when unsharded', () => {
    for (const domain of ORDINARY_EXPLAIN_SHARDS) {
      expect(getOrderedRunners(domain).length).toBeGreaterThan(0)
      expect(parseExplainDomain(domain)).toBe(domain)
    }
    expect(parseExplainDomain(undefined)).toBeUndefined()
    expect(parseExplainDomain('')).toBeUndefined()
    expect(() => parseExplainDomain('unknown-domain')).toThrow('Invalid EXPLAIN_DOMAIN')

    const expectedAll = Object.values(EXPLAIN_DOMAINS).flat()
    expect(getOrderedRunners(undefined)).toEqual(expectedAll)
  })

  it('keeps every scenario runner in at most one domain so domains only share idempotent seed helpers', () => {
    const scenarioOwners = new Map<string, string[]>()
    for (const domain of ORDINARY_EXPLAIN_SHARDS) {
      const seenInDomain = new Set<string>()
      for (const runner of EXPLAIN_DOMAINS[domain]) {
        expect(seenInDomain.has(runner.name)).toBe(false)
        seenInDomain.add(runner.name)
        if (runner.name.startsWith('run'))
          scenarioOwners.set(runner.name, [...(scenarioOwners.get(runner.name) ?? []), domain])
      }
    }
    const duplicated = [...scenarioOwners].filter(([, owners]) => owners.length > 1)
    expect(duplicated).toEqual([])
  })

  it('forbids domain files from importing other domain files', () => {
    const domainFiles = readdirSync(EXPLAIN_DIR).filter(
      file => file.startsWith(DOMAIN_FILE_PREFIX) && file.endsWith(DOMAIN_FILE_SUFFIX),
    )
    const violations = domainFiles.filter(file =>
      /from ['"]\.\/run-ordered-scenarios-/.test(readFileSync(join(EXPLAIN_DIR, file), 'utf8')),
    )
    expect(violations).toEqual([])
  })

  it('forbids import-time registerScenarioContract calls so any domain file can run alone', () => {
    expect(() => assertPlanRegistry([])).not.toThrow()
  })
})

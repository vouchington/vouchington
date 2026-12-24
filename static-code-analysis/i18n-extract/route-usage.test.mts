import type { DependencyResult } from 'no-mistakes'
import { describe, expect, it } from 'vitest'
import { dependencyAliases, dependencyPaths, dependencyResult } from './route-usage.mts'

function result(files: DependencyResult['files']): DependencyResult {
  return { roots: [], files, diagnostics: [], tsconfig_provenance: [] }
}

describe('dependencyResult', () => {
  it('unwraps a dependencies report', () => {
    const report = { type: 'dependencies' as const, result: result([{ path: 'a.tsx', depth: 1 }]) }

    expect(dependencyResult(report, 'label')).toBe(report.result)
  })

  it('throws when the report is missing', () => {
    expect(() => dependencyResult(undefined, '/route')).toThrow(
      'Missing dependency report for /route',
    )
  })

  it('throws when the report type is not dependencies', () => {
    const report = { type: 'symbols' as const, result: result([]) }

    expect(() => dependencyResult(report, '/route')).toThrow('Missing dependency report for /route')
  })

  it('throws when the result has no files', () => {
    const report = { type: 'dependencies' as const, result: {} }

    expect(() => dependencyResult(report, '/route')).toThrow('Missing dependency report for /route')
  })
})

describe('dependencyPaths', () => {
  it('keeps only entries with a string path, in order', () => {
    const paths = dependencyPaths(
      result([
        { path: 'a.tsx', depth: 1 },
        { job: 'build', depth: 2 },
        { path: 'b.ts', depth: 1 },
      ]),
    )

    expect(paths).toEqual(['a.tsx', 'b.ts'])
  })

  it('returns an empty array when no entry has a path', () => {
    expect(dependencyPaths(result([{ procedure: 'user.get', depth: 1 }]))).toEqual([])
  })
})

describe('dependencyAliases', () => {
  it('unions aliases from root files and dependencies, and skips entries with no aliases', () => {
    const aliases = dependencyAliases(
      ['page.tsx'],
      result([
        { path: 'lib.ts', depth: 1 },
        { path: 'data.json', depth: 1 },
        { symbol: 'Page', depth: 1 },
      ]),
      new Map([
        ['page.tsx', new Set(['extracted.page.title'])],
        ['lib.ts', new Set(['shared.label.format', 'extracted.page.title'])],
        ['unreachable.ts', new Set(['nav.home'])],
      ]),
    )

    expect(aliases).toEqual(new Set(['extracted.page.title', 'shared.label.format']))
  })
})

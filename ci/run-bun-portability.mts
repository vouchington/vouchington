import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { coverageConfigForScope } from '../test-helpers/vitest-config/coverage-config.mts'
import { coverageSources, executableLines, filterBunCoverage } from './filter-bun-coverage.mts'
import { projectsForVitestGroup } from './run-vitest-project-group.mts'

const include = coverageConfigForScope('portability').include ?? []

// Keep the existing scope. Bun also reports the image-resize graph and test helpers,
// which would otherwise contribute unrelated hits to other tooling pools.
export function portabilityCoverage(files: string[], lines: Map<string, Set<string>>) {
  if (!include.length) throw new Error('Missing portability coverage scope')
  const { bunOnly } = coverageSources(files)
  for (const source of include) {
    if (!bunOnly.has(source)) throw new Error(`Missing Bun coverage for ${source}`)
    if (!lines.get(source)?.size) throw new Error(`Missing executable lines for ${source}`)
  }
  filterBunCoverage(files, new Map(), lines)
  return files
    .flatMap(file =>
      readFileSync(file, 'utf8')
        .split(/(?<=^end_of_record\n)/m)
        .filter(record =>
          record
            .split('\n')
            .some(line => line.startsWith('SF:') && include.includes(line.slice(3))),
        ),
    )
    .join('')
}

if (import.meta.main) {
  using reports = mkdtempDisposableSync(join(tmpdir(), 'portability-'))
  const coverage = process.env.VITEST_COVERAGE_ENABLED === 'true'
  const files: string[] = []
  for (const project of projectsForVitestGroup('portability')) {
    const args = [
      '--no-env-file',
      'test-helpers/bun-test/run.mts',
      project,
      '--junit',
      `${project}-test-report.junit.xml`,
    ]
    if (coverage) {
      const dir = join(reports.path, project)
      args.push('--coverage-dir', dir)
      files.push(join(dir, 'lcov.info'))
    }
    execFileSync('bun', args, { stdio: 'inherit' })
  }
  if (coverage) {
    mkdirSync('coverage', { recursive: true })
    writeFileSync('coverage/lcov.info', portabilityCoverage(files, await executableLines(include)))
  }
}

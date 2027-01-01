import { spawnSync } from 'node:child_process'
import {
  appendFileSync,
  globSync,
  mkdirSync,
  mkdtempDisposableSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, matchesGlob } from 'node:path'
import {
  projectsForVitestGroup,
  propagateVitestChildCompletion,
} from './run-vitest-project-group.mts'
import { backendBunFiles } from './vitest/backend-bun.mts'

type Command = { command: string; args: string[] }

export function localProjectCommands(
  project: string,
  files: string[],
  directory: string,
  coverage: boolean,
): Command[] {
  if (project === 'backend-platform-stats-cache') {
    const cli = 'test-helpers/bun-test/platform-stats.mts'
    if (files.length)
      return files.map(file => ({ command: 'bun', args: ['--no-env-file', cli, file] }))
    return [
      {
        command: 'bun',
        args: ['--no-env-file', cli, '--batch', directory, ...(coverage ? ['--coverage'] : [])],
      },
    ]
  }
  if (project === 'backend-data-stores') {
    const stores = files.length ? files : backendBunFiles(project, ['--shard', '1/1'])
    if (!stores.length) throw new Error('No backend-data-stores files found')
    // The entire store inventory exceeds macOS ARG_MAX. Keep whole 16-file batches together.
    const commands: Command[] = []
    for (let i = 0; i < stores.length; i += 1024) {
      commands.push({
        command: 'bun',
        args: [
          '--no-env-file',
          'test-helpers/bun-test/data-stores.mts',
          '--shared',
          '--workers',
          '3',
          '--reports',
          `${directory}-${i}`,
          ...stores.slice(i, i + 1024),
        ],
      })
    }
    return commands
  }
  return [
    {
      command: 'bun',
      args: [
        '--no-env-file',
        'test-helpers/bun-test/run.mts',
        project,
        ...(coverage ? ['--coverage-dir', directory] : []),
        ...files,
      ],
    },
  ]
}

export async function localGroupAssignments(group: string, files: string[]) {
  const projects = projectsForVitestGroup(group)
  if (!files.length) return projects.map(project => ({ project, files: [] as string[] }))
  // Resolve file ownership before launching any suite, especially credentialed projects.
  const { default: config } = await import('../vitest.config.mts')
  const entries = config.test?.projects ?? []
  const result = []
  for (const project of projects) {
    const entry = entries.find(
      value => typeof value === 'object' && 'test' in value && value.test?.name === project,
    )
    const test = entry && typeof entry === 'object' && 'test' in entry ? entry.test : undefined
    if (!test?.include) throw new Error(`Missing test patterns for ${project}`)
    const selected = files.filter(
      file =>
        test.include?.some(pattern => matchesGlob(file, pattern)) &&
        !test.exclude?.some(pattern => matchesGlob(file, pattern)),
    )
    if (selected.length) result.push({ project, files: selected })
  }
  if (!result.length) throw new Error(`No matching test files in ${group}`)
  return result
}

export function combineLocalCoverage(directory: string, target: string) {
  const reports = globSync('**/lcov.info', { cwd: directory }).toSorted()
  if (!reports.length) throw new Error('No Bun LCOV reports found')
  mkdirSync(target, { recursive: true })
  const output = join(target, 'lcov.info')
  writeFileSync(output, '')
  for (const report of reports) {
    const content = readFileSync(join(directory, report), 'utf8')
    appendFileSync(output, content.endsWith('\n') ? content : `${content}\n`)
  }
}

async function main() {
  const [group, ...forwarded] = process.argv.slice(2)
  if (!group) throw new Error('Expected a project group')
  const coverage = forwarded[0] === '--coverage'
  const files = [...new Set(coverage ? forwarded.slice(1) : forwarded)]
  using reports = mkdtempDisposableSync(join(tmpdir(), 'local-bun-group-'))
  const plan = await localGroupAssignments(group, files)
  for (const [index, assignment] of plan.entries()) {
    const directory = join(reports.path, String(index))
    for (const { command, args } of localProjectCommands(
      assignment.project,
      assignment.files,
      directory,
      coverage,
    )) {
      const result = spawnSync(command, args, {
        env: { ...process.env, VITEST_COVERAGE_ENABLED: String(coverage) },
        stdio: 'inherit',
      })
      if (result.error) throw result.error
      if (result.status !== 0) return { code: result.status, signal: result.signal }
    }
  }
  if (coverage) combineLocalCoverage(reports.path, 'coverage')
  return { code: 0, signal: null }
}

if (import.meta.main) propagateVitestChildCompletion(await main())

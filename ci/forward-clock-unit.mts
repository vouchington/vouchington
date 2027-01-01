import { spawnSync } from 'node:child_process'
import { mkdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { matchesGlob } from 'node:path'
import { CLOCK_INCOMPATIBLE_TEST_GLOBS, projectsForJob } from './forward-clock.mts'
import { backendBunFiles } from './vitest/backend-bun.mts'

// The budget entry is separate from 1/N through N/N. Apply the shard only once,
// then pass explicit paths to both launchers and the JUnit inventory check.
export function clockUnitAssignments(shard: string, cwd = process.cwd()) {
  return projectsForJob('test-backend-unit').flatMap(project => {
    const files = backendBunFiles(project, ['--shard', shard], cwd).filter(
      file => !CLOCK_INCOMPATIBLE_TEST_GLOBS.some(glob => matchesGlob(file, glob)),
    )
    return files.length ? [{ project, files }] : []
  })
}

export function runClockUnit(
  shard: string,
  report: string,
  cwd = process.cwd(),
  run = (command: string, args: string[], env: NodeJS.ProcessEnv) =>
    spawnSync(command, args, { cwd, env, stdio: 'inherit' }).status,
) {
  const assignments = clockUnitAssignments(shard, cwd)
  if (!assignments.length) throw new Error(`Empty forward-clock unit shard: ${shard}`)
  const env = {
    ...process.env,
    FORWARD_CLOCK_DIAGNOSTIC: 'true',
    VITEST_COVERAGE_ENABLED: 'false',
    VITEST_JUNIT_OUTPUT_FILE: report,
  }
  mkdirSync(`${cwd}/coverage-bun`)
  const marker = `${cwd}/${report}.failed`
  let mixed = '0'
  const failed: string[] = []
  for (const { project, files } of assignments) {
    const status =
      project === 'backend-data-stores'
        ? run(
            'bun',
            [
              '--no-env-file',
              'test-helpers/bun-test/data-stores.mts',
              '--shared',
              '--workers',
              '3',
              '--forward-clock',
              '--reports',
              `coverage-bun/${project}`,
              ...files,
            ],
            env,
          )
        : run(
            'bun',
            [
              '--no-env-file',
              'test-helpers/bun-test/run.mts',
              project,
              '--forward-clock',
              '--junit',
              `${project.replaceAll('/', '-')}.junit.xml`,
              ...files,
            ],
            env,
          )
    // The regular backend merger keeps partial reports on failure and verifies
    // successful suites against the assigned files. Never skip a later project.
    const merged = run(
      'python3',
      ['.github/workflows/backend-unit/merge.py', mixed, project, ...files],
      env,
    )
    const present = statSync(`${cwd}/${report}`, { throwIfNoEntry: false })?.size
    // An interrupted shard can upload a passing prefix of its assigned projects.
    if (present && mixed === '0') {
      writeFileSync(marker, 'incomplete')
      mixed = '1'
    }
    if (!present || status !== 0 || merged !== 0) failed.push(project)
  }
  if (failed.length) {
    if (mixed === '1') writeFileSync(marker, failed.join('\n'))
    throw new Error(`Forward-clock failures: ${failed.join(', ')}`)
  }
  unlinkSync(marker)
}

if (import.meta.main) {
  const [shard, report] = process.argv.slice(2)
  if (!shard || !report) throw new Error('Expected a unit shard and JUnit output path')
  runClockUnit(shard, report)
}

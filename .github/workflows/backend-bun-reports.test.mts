import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('backend Bun reports', () => {
  const queue = 'backend/worker.real-glide.mock.test.mts'
  const ordinary = 'backend/service.test.mts'
  const mock = 'backend/queues/item.mock.test.mts'
  it.each([
    { reported: [ordinary, queue], status: 0 },
    { reported: [ordinary, queue], status: 1, failures: 1 },
    { reported: [queue], status: 1 },
    { reported: [queue, queue], status: 1 },
    { reported: [queue, ordinary, mock], status: 1 },
    { reported: [], status: 1 },
  ])(
    'checks outer Bun suites against the assignment ($reported)',
    ({ reported, status, failures = 0 }) => {
      const directory = mkdtempSync(join(tmpdir(), 'bun-assignment-'))
      try {
        const suites = reported.map(
          file =>
            `<testsuite file="${file}" tests="1" failures="${failures}" time="2"><testsuite file="${file}" time="1"/></testsuite>`,
        )
        writeFileSync(
          join(directory, 'project.junit.xml'),
          `<testsuites>${suites.join('')}</testsuites>`,
        )
        const result = spawnSync(
          'python3',
          [
            join(process.cwd(), '.github/workflows/backend-unit/merge.py'),
            '0',
            'project',
            queue,
            ordinary,
          ],
          {
            cwd: directory,
            encoding: 'utf8',
            env: {
              ...process.env,
              VITEST_JUNIT_OUTPUT_FILE: 'report.xml',
              VITEST_TIMINGS_REPORT_FILE: 'timings.json',
              VITEST_COVERAGE_ENABLED: 'false',
            },
          },
        )
        expect(result.status).toBe(status)
        expect(result.stderr.includes('project Bun JUnit mismatch')).toBe(status !== 0 && !failures)
        expect(existsSync(join(directory, 'report.xml'))).toBe(true)
        expect(existsSync(join(directory, 'timings.json'))).toBe(status === 0)
      } finally {
        rmSync(directory, { force: true, recursive: true })
      }
    },
  )
})

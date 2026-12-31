import { mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { runStoreBatches } from './bun-test/data-store-batches.mts'

async function runWithJunitOnly(enabled: string | undefined) {
  using root = mkdtempDisposableSync(join(tmpdir(), 'store-coverage-'))
  vi.stubEnv('VITEST_COVERAGE_ENABLED', enabled)
  try {
    const directory = join(root.path, '1')
    return await runStoreBatches(
      root.path,
      ['backend/fixture.test.mts'],
      async (_, args) => {
        expect(args.filter(arg => arg.startsWith('--coverage'))).toEqual(
          enabled === 'false'
            ? []
            : ['--coverage', '--coverage-reporter=lcov', `--coverage-dir=${directory}`],
        )
        writeFileSync(join(directory, 'junit.xml'), '<testsuites skipped="0"/>')
        return { status: 0 }
      },
      2,
      true,
    )
  } finally {
    vi.unstubAllEnvs()
  }
}

describe('Bun store batch coverage', () => {
  it('keeps repository records around temporary imports in batch reports', async () => {
    using root = mkdtempDisposableSync(join(tmpdir(), 'store-coverage-'))
    const directory = join(root.path, '1')
    const report = join(directory, 'lcov.info')
    const first = 'TN:\nSF:backend/first.mts\nDA:1,1\nend_of_record\n'
    const last = 'TN:\nSF:backend/last.mts\nDA:1,0\nend_of_record\n'
    vi.stubEnv('VITEST_COVERAGE_ENABLED', 'true')
    try {
      const status = await runStoreBatches(root.path, ['backend/fixture.test.mts'], async () => {
        writeFileSync(join(directory, 'junit.xml'), '<testsuites skipped="0"/>')
        writeFileSync(
          report,
          `${first}TN:\nSF:../../tmp/0000-not-sql.mts\nDA:1,1\nend_of_record\n${last}`,
        )
        return { status: 0 }
      })
      expect(status).toBe(0)
      expect(readFileSync(report, 'utf8')).toBe(first + last)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it.each([undefined, 'true'])('requires LCOV when VITEST_COVERAGE_ENABLED=%s', async enabled => {
    await expect(runWithJunitOnly(enabled)).rejects.toThrow('lcov.info')
  })

  it('accepts JUnit alone when coverage is explicitly off', async () => {
    await expect(runWithJunitOnly('false')).resolves.toBe(0)
  })
})

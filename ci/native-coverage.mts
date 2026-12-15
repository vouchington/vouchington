import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { createVitest } from 'vitest/node'

const [, , input, reportsDirectory, ...include] = process.argv
if (!input || !reportsDirectory || !include.length)
  throw new Error('Expected V8 directory, report directory and source globs')

// Native Node strips types in place. Vite transforms would move the V8 offsets.
// Use Vitest's statement counters so comments cannot inflate patch coverage.
const context = await createVitest({
  config: false,
  watch: false,
  experimental: { viteModuleRunner: false },
  coverage: {
    enabled: true,
    provider: 'v8',
    reporter: ['lcovonly'],
    include,
    exclude: ['**/*.test.mts'],
    reportsDirectory,
    clean: false,
  },
})
try {
  const provider = await context.createCoverageProvider()
  if (!provider) throw new Error('V8 coverage provider unavailable')
  const files = (await readdir(input)).filter(
    file => file.startsWith('coverage-') && file.endsWith('.json'),
  )
  if (!files.length) throw new Error('No native V8 reports found')
  await Promise.all(
    files.map(async file =>
      provider.onAfterSuiteRun({
        coverage: join(input, file),
        testFiles: [file],
        environment: 'ssr',
      }),
    ),
  )
  // Only include executed files. Vitest adds zero-hit counters for untested files on a full run.
  const run = { allTestsRun: false }
  await provider.reportCoverage(await provider.generateCoverage(run), run)
  if (!(await stat(join(reportsDirectory, 'lcov.info'))).size)
    throw new Error('Empty native coverage report')
} finally {
  await context.close()
}

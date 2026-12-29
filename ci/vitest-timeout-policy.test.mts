import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parse as parseJsonc } from 'jsonc-parser'
import { describe, expect, it } from 'vitest'
import { ChildCommandCleanupError, runChildCommand } from 'vouchington-tooling/dead-code'
import { createFixtureDeadline } from '@vouchington/vitest/fixture-deadline'

const binary = resolve('node_modules/.bin/oxlint')
const require = createRequire(resolve('.oxlintrc.json'))

function writeFixtureConfig(configPath: string, root: string): string {
  for (const path of new Set(['.oxlintrc.json', '.oxlintrc.react.json', configPath])) {
    const config = parseJsonc(readFileSync(path, 'utf8')) as {
      jsPlugins?: Array<string | { name: string; specifier: string }>
    }
    config.jsPlugins = config.jsPlugins?.map(plugin =>
      typeof plugin === 'string'
        ? { name: plugin.replace(/^eslint-plugin-/, ''), specifier: require.resolve(plugin) }
        : { ...plugin, specifier: require.resolve(plugin.specifier) },
    )
    const target = join(root, path)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, JSON.stringify(config))
  }
  return join(root, configPath)
}

type NativeReport = { diagnostics: { code: string; filename: string }[] }

async function analyzeFixture(configPath: string, prepare: (root: string) => string[]) {
  const remaining = createFixtureDeadline()
  const root = mkdtempSync(join(tmpdir(), 'vitest-timeout-policy-'))
  const errors: unknown[] = []
  let removalSafe = true
  let result: { root: string; status: number; report: NativeReport } | undefined
  try {
    const config = writeFixtureConfig(configPath, root)
    const files = prepare(root)
    const output = join(root, 'native-report.json')
    let status = 0
    try {
      await runChildCommand(
        '/bin/sh',
        [
          '-c',
          'output=$1; shift; exec "$@" > "$output"',
          'vitest-timeout-fixture',
          output,
          binary,
          '--config',
          config,
          '--format',
          'json',
          ...files,
        ],
        root,
        remaining,
      )
    } catch (err) {
      if (err instanceof ChildCommandCleanupError) {
        removalSafe = false
        throw err
      }
      if (!(err instanceof Error && 'code' in err && err.code === 1)) throw err
      status = 1 // The real native lint-finding exit, not an execution/cleanup failure.
    }
    const report = JSON.parse(readFileSync(output, 'utf8')) as NativeReport
    expect(Array.isArray(report.diagnostics)).toBe(true)
    remaining()
    result = { root, status, report }
  } catch (err) {
    errors.push(err)
  } finally {
    if (removalSafe) {
      try {
        rmSync(root, { recursive: true, force: true })
      } catch (err) {
        errors.push(err)
      }
    } else {
      console.error('Owned native fixture retained after unconfirmed process-group cleanup', root)
    }
  }
  if (errors.length === 1) throw errors[0]
  if (errors.length > 1)
    throw new AggregateError(errors, 'Timeout fixture and cleanup failed', { cause: errors[0] })
  if (result === undefined) throw new Error('Native timeout fixture did not produce a report')
  return result
}

describe('native tooling Vitest timeout policy', () => {
  it.each([
    { timeout: 5000, rejected: false },
    { timeout: 5001, rejected: true },
  ])(
    'root config enforces the default timeout boundary at $timeout',
    async ({ timeout, rejected }) => {
      const { status, report } = await analyzeFixture('.oxlintrc.json', root => {
        writeFileSync(
          join(root, 'vitest.config.mts'),
          `import { defineConfig } from 'vitest/config'; export default defineConfig({ test: { testTimeout: ${timeout}, hookTimeout: ${timeout} } })`,
        )
        return ['vitest.config.mts']
      })
      expect(status).toBe(rejected ? 1 : 0)
      expect(report.diagnostics.some(item => item.code === 'no-mistakes(vitest-timeout-cap)')).toBe(
        rejected,
      )
    },
  )
})

describe('nested Oxlint test assertion policy', () => {
  it.each([
    'backend/agents',
    'backend/scripts',
    'backend/services/crawler-rss',
    'backend/test-helpers/entities',
    'ci',
    'email-templates',
    'playwright',
    'static-code-analysis',
    'web',
  ])('enforces all four assertion rules with %s selected directly', async directory => {
    const { report } = await analyzeFixture(`${directory}/.oxlintrc.json`, root => {
      const file = join(directory, 'assertions.test.mts')
      writeFileSync(
        join(root, file),
        `import { expect, it } from 'vitest'
        it('checks a rejection, styling, elapsed time and a resolved value', async () => {
          const start = Date.now()
          expect(document.body).toHaveClass('hidden')
          expect(async () => { throw new Error('failed') }).toThrow('failed')
          expect(Date.now() - start).toBeLessThan(100)
          await expect(Promise.resolve()).resolves.not.toThrow()
        })`,
      )
      return [file]
    })
    const codes = report.diagnostics.map(item => item.code)
    expect(codes).toContain('no-mistakes(test-no-async-to-throw)')
    expect(codes).toContain('no-mistakes(test-no-style-class-assertion)')
    expect(codes).toContain('no-mistakes(test-no-wall-time-assertions)')
    expect(codes).toContain('no-mistakes(test-no-nullish-tolerant-assertion)')
  })
})

describe('queue assertion policy', () => {
  it('rejects synchronous throw assertions only for known async enqueue calls', async () => {
    const { report } = await analyzeFixture('.oxlintrc.json', root => {
      const directory = 'backend/queues/urls-domains-blacklist'
      mkdirSync(join(root, directory), { recursive: true })
      const invalid = join(directory, 'invalid.test.mts')
      const valid = join(directory, 'valid.test.mts')
      const imports = `import { expect } from 'vitest'
        import { enqueueBulkSourceSyncs as enqueue } from './enqueues.mts'
        import * as queues from '@queues/urls-domains-blacklist/enqueues'
        import { enqueueAppealResolution, enqueueAppealResolutionQueued } from '@queues/ai-agents/enqueues/appeal-resolution'
      `
      writeFileSync(
        join(root, invalid),
        `${imports}
        import { enqueueWorkBestEffort } from './enqueues.mts'
        expect(() => enqueueWorkBestEffort()).not.toThrow()
        expect(() => enqueue([])).toThrow()
        expect(() => queues.enqueueBulkSourceSyncs([])).not.toThrow()
        expect(() => enqueueAppealResolutionQueued('id', 'run')).toThrow()
        function check(queue: { enqueueWork(): Promise<void> }) {
          expect(() => queue.enqueueWork()).not.toThrow()
        }
      `,
      )
      writeFileSync(
        join(root, valid),
        `${imports}
        await expect(enqueue([])).rejects.toThrow()
        expect(await queues.enqueueBulkSourceSyncs([])).toBeUndefined()
        expect(() => enqueueAppealResolution('id', 'run')).not.toThrow()
      `,
      )
      const sibling = 'backend/queues/ai-agents/enqueues'
      mkdirSync(join(root, sibling), { recursive: true })
      const siblingInvalid = join(sibling, 'invalid.test.mts')
      const siblingValid = join(sibling, 'valid.test.mts')
      const siblingImports = `import { expect } from 'vitest'
        import { enqueueStoryPostAgent as submit } from './story-post.mts'
        import * as appeal from './appeal-resolution.mts'
      `
      writeFileSync(
        join(root, siblingInvalid),
        `${siblingImports}
        import { enqueueReportJudgement } from '@queues/ai-agents/enqueues/report-judgement'
        expect(() => enqueueReportJudgement('id')).toThrow()
        expect(() => submit('id')).toThrow()
        expect(() => appeal.enqueueAppealResolutionQueued('id', 'run')).not.toThrow()
      `,
      )
      writeFileSync(
        join(root, siblingValid),
        `${siblingImports}
        import { enqueueBulkUpdateEntityRelationElectionVoteStats } from './elections.mts'
        expect(() => enqueueBulkUpdateEntityRelationElectionVoteStats([])).toThrow()
        await expect(submit('id')).rejects.toThrow()
        expect(() => appeal.enqueueAppealResolution('id', 'run')).not.toThrow()
      `,
      )
      return [invalid, valid, siblingInvalid, siblingValid]
    })
    const findings = report.diagnostics.filter(
      item => item.code === 'no-mistakes(test-no-async-to-throw)',
    )
    expect(findings).toHaveLength(8)
    for (const finding of findings) expect(finding.filename).toMatch(/\/invalid\.test\.mts$/u)
  })
})

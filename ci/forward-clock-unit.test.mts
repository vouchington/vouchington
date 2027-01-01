import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { runStoreBatches } from '../test-helpers/bun-test/data-store-batches.mts'
import { runDataStores } from '../test-helpers/bun-test/data-stores.mts'
import { failedTestNames } from './forward-clock-report.mts'
import { clockUnitAssignments, runClockUnit } from './forward-clock-unit.mts'

const store = 'backend/queues/a.test.mts'
const mock = 'backend/queues/b.mock.test.mts'
const glide = 'backend/queues/c.real-glide.test.mts'

function seed(root: string, files: string[]) {
  for (const file of files) {
    mkdirSync(join(root, dirname(file)), { recursive: true })
    writeFileSync(join(root, file), '')
  }
}

describe('forward-clock backend unit shards', () => {
  it('partitions each project exactly once, without empty runs or incompatible files', () => {
    using root = mkdtempDisposableSync(join(tmpdir(), 'clock-unit-'))
    const wanted = [store, mock, glide, 'backend/queues/d.test.mts']
    seed(root.path, [
      ...wanted,
      'backend/services/rss-feeds/__tests__/fetch.generated.test.mts',
      'backend/api/route-member-budget.test.mts',
      'backend/services/browser-crawl/crawl.integration.test.mts',
    ])
    const projects = ['1/2', '2/2'].flatMap(shard => clockUnitAssignments(shard, root.path))
    expect(projects.every(({ files }) => files.length > 0)).toBe(true)
    expect(projects.flatMap(({ files }) => files).toSorted()).toEqual(wanted.toSorted())
    expect(() => runClockUnit('9/9', 'empty.junit.xml', root.path)).toThrow('Empty forward-clock')
  })

  it('rejects a shifted-clock exclusion before launching the store coordinator', async () => {
    using root = mkdtempDisposableSync(join(tmpdir(), 'clock-stores-'))
    await expect(
      runDataStores([
        '--forward-clock',
        '--reports',
        join(root.path, 'reports'),
        'backend/services/rss-feeds/__tests__/fetch.generated.test.mts',
      ]),
    ).rejects.toThrow('Duplicate or unowned')
  })

  it('forwards the shifted mode to the shared store batches', async () => {
    using root = mkdtempDisposableSync(join(tmpdir(), 'clock-stores-'))
    const owned = 'backend/data-stores/psql/cursors.test.mts'
    const status = await runDataStores(
      ['--shared', '--forward-clock', '--reports', join(root.path, 'reports'), owned],
      async (_, args) => {
        expect(args.slice(-3)).toEqual(['--shared', '--forward-clock', owned])
        return { status: 7 }
      },
    )
    expect(status).toBe(7)
  })

  it('records the first failed batch and still runs the remaining shifted files', async () => {
    using root = mkdtempDisposableSync(join(tmpdir(), 'clock-stores-'))
    const selected = Array.from({ length: 33 }, (_, i) => `backend/service-${i}.test.mts`)
    const batches = vi.fn<(files: string[]) => void>()
    const status = await runStoreBatches(
      root.path,
      selected,
      async (_, args) => {
        batches(args.filter(arg => arg.endsWith('.test.mts')))
        if (args.includes(`./${selected[0]}`)) return { status: 7 }
        const dir = join(root.path, String(batches.mock.calls.length))
        writeFileSync(join(dir, 'junit.xml'), '<testsuites skipped="0"/>')
        writeFileSync(join(dir, 'lcov.info'), 'end_of_record')
        return { status: 0 }
      },
      2,
      true,
      true,
    )
    expect(status).toBe(7)
    expect(batches.mock.calls.flatMap(([files]) => files)).toEqual(
      selected.map(file => `./${file}`),
    )
  })

  it('keeps later projects and partial JUnit after a store failure and a missing report', () => {
    using root = mkdtempDisposableSync(join(tmpdir(), 'clock-unit-'))
    seed(root.path, [store, mock, glide])
    const report = 'unit.junit.xml'
    const run = (command: string, args: string[], env: NodeJS.ProcessEnv) => {
      expect(env.VITEST_COVERAGE_ENABLED).toBe('false')
      if (command === 'python3') {
        return spawnSync(command, [resolve(args[0]!), ...args.slice(1)], {
          cwd: root.path,
          env,
        }).status
      }
      expect(args).toContain('--forward-clock')
      expect(args).not.toContain('--shard')
      if (args.includes(mock)) return 0
      const stores = command === 'node'
      const file = stores ? store : glide
      expect(args.at(-1)).toBe(file)
      const xml = stores
        ? join(root.path, args[args.indexOf('--reports') + 1]!, '1/junit.xml')
        : join(root.path, args[args.indexOf('--junit') + 1]!)
      mkdirSync(dirname(xml), { recursive: true })
      writeFileSync(
        xml,
        `<testsuites><testsuite file="${file}" tests="1" failures="1" skipped="0" time="1"><testcase name="fails" file="${file}"><failure/></testcase></testsuite></testsuites>`,
      )
      return 1
    }
    expect(() => runClockUnit('1/1', report, root.path, run)).toThrow('Forward-clock failures')
    expect(failedTestNames(readFileSync(join(root.path, report), 'utf8'))).toEqual([
      `${store} > fails`,
      `${glide} > fails`,
    ])
    expect(readFileSync(join(root.path, `${report}.failed`), 'utf8')).toContain('backend-mocks')
  })
})

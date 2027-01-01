import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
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

  it('marks a passing prefix incomplete until every assigned project has finished', () => {
    using root = mkdtempDisposableSync(join(tmpdir(), 'clock-unit-'))
    seed(root.path, [store, mock])
    const report = 'partial.junit.xml'
    const xml = join(root.path, report)
    const marker = `${xml}.failed`
    let markers: boolean[] = []
    runClockUnit('1/1', report, root.path, command => {
      if (command === 'python3') {
        writeFileSync(xml, '<testsuites/>')
      } else {
        markers = [...markers, existsSync(marker)]
      }
      return 0
    })
    expect(markers).toEqual([false, true])
    expect(existsSync(marker)).toBe(false)
  })

  it.each(['pass', 'mismatch', 'fail'])(
    'checks a later %s after a store failure and missing report',
    outcome => {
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
        expect(command).toBe('bun')
        expect(args[0]).toBe('--no-env-file')
        const stores = args[1] === 'test-helpers/bun-test/data-stores.mts'
        const file = stores ? store : glide
        expect(args.at(-1)).toBe(file)
        const xml = stores
          ? join(root.path, args[args.indexOf('--reports') + 1]!, '1/junit.xml')
          : join(root.path, args[args.indexOf('--junit') + 1]!)
        mkdirSync(dirname(xml), { recursive: true })
        const fails = stores || outcome === 'fail'
        const reported = !stores && outcome === 'mismatch' ? mock : file
        writeFileSync(
          xml,
          `<testsuites><testsuite file="${reported}" tests="1" failures="${Number(fails)}" skipped="0" time="1"><testcase name="fails" file="${reported}">${fails ? '<failure/>' : ''}</testcase></testsuite></testsuites>`,
        )
        return Number(fails)
      }
      expect(() => runClockUnit('1/1', report, root.path, run)).toThrow('Forward-clock failures')
      expect(failedTestNames(readFileSync(join(root.path, report), 'utf8'))).toEqual([
        `${store} > fails`,
        ...(outcome === 'fail' ? [`${glide} > fails`] : []),
      ])
      expect(
        readFileSync(join(root.path, `${report}.failed`), 'utf8')
          .split('\n')
          .toSorted(),
      ).toEqual(
        [
          'backend-data-stores',
          'backend-mocks',
          ...(outcome === 'pass' ? [] : ['backend-real-glide-mq']),
        ].toSorted(),
      )
    },
  )
})

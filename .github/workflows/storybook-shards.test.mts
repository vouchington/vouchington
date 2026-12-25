import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { JSDOM } from 'jsdom'
import { describe, expect, it, onTestFinished } from 'vitest'

const scripts = resolve('.github/workflows/storybook')

describe('Storybook browser shard planning', () => {
  it.each([
    [0, [1]],
    [200, [1]],
    [201, [1, 2]],
    [400, [1, 2]],
    [401, [1, 2, 3]],
    ['[]', [1]],
  ] as const)('plans selection %j', (input, shards) => {
    // Encode zero files separately from the literal [] that skips the browser job.
    const selection =
      typeof input === 'string'
        ? input
        : gzipSync(
            JSON.stringify(Array.from({ length: input }, (_, i) => `story-${i}.stories.tsx`)),
          ).toString('base64')
    const output = execFileSync('python3', [join(scripts, 'plan.py'), selection], {
      encoding: 'utf8',
    })
    expect(JSON.parse(output.trim().replace(/^shards=/, ''))).toEqual(shards)
  })

  it('counts the story files in the checkout when every story runs', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'storybook-plan-'))
    onTestFinished(() => rmSync(cwd, { recursive: true, force: true }))
    const plan = () =>
      spawnSync('python3', [join(scripts, 'plan.py'), ''], { cwd, encoding: 'utf8' })
    expect(plan().status).toBe(1)

    const nested = join(cwd, 'web/storybook/nested')
    mkdirSync(nested, { recursive: true })
    for (let index = 0; index < 200; index++)
      writeFileSync(join(nested, `story-${index}.stories.tsx`), '')
    writeFileSync(join(nested, 'helper.tsx'), '')
    expect(plan().stdout.trim()).toBe('shards=[1]')

    writeFileSync(join(cwd, 'web/storybook/one-more.stories.ts'), '')
    expect(plan().stdout.trim()).toBe('shards=[1, 2]')
  })
})

const junit = 'report.junit.xml'
const lcov = 'coverage/lcov.info'

function merge(cwd: string, missing?: string) {
  for (const id of [1, 2]) {
    const dir = join(cwd, 'results', `storybook-results-${id}`)
    mkdirSync(join(dir, 'coverage'), { recursive: true })
    if (id !== 2 || missing !== junit) {
      writeFileSync(
        join(dir, junit),
        `<testsuites><testsuite name="suite-${id}" tests="1" failures="${id - 1}" time="${id}"><testcase name="story-${id}">${id === 2 ? '<failure message="failed"/>' : ''}</testcase></testsuite></testsuites>`,
      )
    }
    if (id !== 2 || missing !== lcov) {
      writeFileSync(join(dir, lcov), `SF:story-${id}.tsx\nDA:1,${id}\nend_of_record\n`)
    }
  }
  return spawnSync('python3', [join(scripts, 'merge.py'), '[1,2]', 'true'], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, VITEST_JUNIT_OUTPUT_FILE: junit },
  })
}

describe('Storybook browser shard reports', () => {
  function workspace() {
    const cwd = mkdtempSync(join(tmpdir(), 'storybook-reports-'))
    return { cwd, cleanup: () => rmSync(cwd, { recursive: true, force: true }) }
  }

  it('keeps both suites, their test outcomes and both coverage records', () => {
    const { cwd, cleanup } = workspace()
    onTestFinished(cleanup)
    const result = merge(cwd)
    expect({ status: result.status, stderr: result.stderr }).toEqual({ status: 0, stderr: '' })
    const { document } = new JSDOM(readFileSync(join(cwd, junit), 'utf8'), {
      contentType: 'application/xml',
    }).window
    const root = document.documentElement
    expect(root.tagName).toBe('testsuites')
    expect(root.getAttribute('tests')).toBe('2')
    expect(root.getAttribute('failures')).toBe('1')
    expect(Number(root.getAttribute('time'))).toBe(3)
    expect(
      Array.from(root.querySelectorAll('testsuite > testcase'), test => test.getAttribute('name')),
    ).toEqual(['story-1', 'story-2'])
    expect(root.querySelector('testcase[name="story-2"] > failure')?.getAttribute('message')).toBe(
      'failed',
    )
    expect(readFileSync(join(cwd, lcov), 'utf8')).toBe(
      'SF:story-1.tsx\nDA:1,1\nend_of_record\nSF:story-2.tsx\nDA:1,2\nend_of_record\n',
    )
  })

  it.each([junit, lcov])('fails when shard 2 omits %s', missing => {
    const { cwd, cleanup } = workspace()
    onTestFinished(cleanup)
    const result = merge(cwd, missing)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(`storybook-results-2/${missing}`)
  })
})

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it, onTestFinished, vi } from 'vitest'

import { parseJunit, testFilePath } from './junit.mts'
import { main, settings } from './main.mts'
import { measure, plannerErrorRun } from './measure.mts'
import { renderSummary } from './report.mts'

const vitestXml = `<testsuites>
<testsuite name="backend/a.test.mts" tests="2">
<testcase classname="backend/a.test.mts" name="one &amp; two" time="1.5"></testcase>
<testcase classname="backend/a.test.mts" name="two" time="0.5"><failure message="boom"/></testcase>
</testsuite>
<testsuite name="backend/b.test.mts"><testcase name="skipped" time="2"/></testsuite>
</testsuites>`

const playwrightXml = `<testsuites><testsuite name="x.spec.mts">
<testcase classname="[chromium] › playwright/tests/x.spec.mts:3:5 › title" name="t" time="4"><error/></testcase>
<testcase file="./playwright/tests/y.spec.mts" name="t" time="1"/>
</testsuite></testsuites>`

const envNames = [
  'JUNIT_DIR',
  'VITEST_PLAN',
  'PLAYWRIGHT_PLAN',
  'OUT_DIR',
  'GITHUB_STEP_SUMMARY',
  'SOURCE_RUN_ID',
  'SOURCE_ATTEMPT',
  'SOURCE_EVENT',
  'SOURCE_WORKFLOW',
  'HEAD_SHA',
  'BASE_REF',
]

function stubEnv(values: Record<string, string>): void {
  for (const name of envNames) vi.stubEnv(name, values[name])
}

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'test-plan-shadow-'))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  vi.spyOn(process.stdout, 'write').mockReturnValue(true)
  onTestFinished(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })
  return root
}

describe('parseJunit', () => {
  it('sums durations per file and flags failures', () => {
    expect(parseJunit(vitestXml)).toEqual([
      { file: 'backend/a.test.mts', seconds: 2, failed: true },
      { file: 'backend/b.test.mts', seconds: 2, failed: false },
    ])
  })

  it('reads Playwright labels and file attributes', () => {
    expect(parseJunit(playwrightXml).map(({ file, failed }) => [file, failed])).toEqual([
      ['playwright/tests/x.spec.mts', true],
      ['playwright/tests/y.spec.mts', false],
    ])
  })

  it('decodes entities and tolerates unnamed suites', () => {
    const xml = '<testsuite><testcase name="x" file="a&lt;b&gt;&quot;&apos;.test.mts"/></testsuite>'
    expect(parseJunit(xml).map(entry => entry.file)).toEqual([`a<b>"'.test.mts`])
    expect(parseJunit('<testsuite><testcase name="x"/></testsuite>')).toEqual([])
  })

  it('ignores cases with no resolvable file and untimed cases', () => {
    expect(parseJunit('<testcase name="orphan" time="3"/>')).toEqual([])
    expect(parseJunit('<testcase classname="a.test.mts"/>')).toEqual([
      { file: 'a.test.mts', seconds: 0, failed: false },
    ])
    expect(testFilePath('a.test.mts')).toBe('a.test.mts')
  })
})

describe('measure', () => {
  const files = parseJunit(vitestXml)

  it('counts unplanned files as saved time and failing ones as misses', () => {
    const result = measure({ selected_tests: ['backend/b.test.mts'] }, files)
    expect(result).toMatchObject({
      totalFiles: 2,
      plannedFiles: 1,
      unplannedFiles: 1,
      savedSeconds: 2,
      totalSeconds: 4,
      misses: ['backend/a.test.mts'],
      plannedFailures: [],
      fallback: false,
    })
  })

  it('records failed planned files as the miss-rate denominator', () => {
    const result = measure({ selected_tests: ['backend/a.test.mts'] }, files)
    expect(result).toMatchObject({ misses: [], plannedFailures: ['backend/a.test.mts'] })
  })

  it('matches by path suffix in either direction', () => {
    const result = measure({ selected_tests: ['repo/backend/a.test.mts'] }, files)
    expect(result.misses).toEqual([])
    expect(measure({ selected_tests: [{ test_file: 'a.test.mts' }] }, files).plannedFiles).toBe(1)
  })

  it('keeps the fallback reason and warnings from the plan', () => {
    const result = measure(
      {
        fallback_triggered: true,
        fallback_reason: 'setup is dynamic',
        warnings: [{ type: 'vitest-setup-dynamic', file: 'vitest.config.mts', line: 90 }],
      },
      files,
    )
    expect(result.fallbackReason).toBe('setup is dynamic')
    expect(result.warnings).toEqual([
      { type: 'vitest-setup-dynamic', file: 'vitest.config.mts', line: 90 },
    ])
    expect(measure({ selected_tests: [] }, files)).toMatchObject({
      fallbackReason: null,
      warnings: [],
    })
  })

  it('plans everything on a full-suite fallback', () => {
    expect(measure({ fallback_triggered: true }, files)).toMatchObject({
      plannedFiles: 2,
      savedSeconds: 0,
      misses: [],
      plannedFailures: ['backend/a.test.mts'],
      fallback: true,
    })
  })

  it('counts a planner error as a full run with no saving and no misses', () => {
    const error = { error: 'no plan', exitCode: 124, stderrTail: '' }
    expect(plannerErrorRun(error, files)).toMatchObject({
      fallback: true,
      fallbackReason: 'full suite (planner error)',
      savedSeconds: 0,
      misses: [],
      plannerError: error,
    })
  })
})

describe('renderSummary and main', () => {
  it('renders misses, fallbacks and plan errors', () => {
    const text = renderSummary({
      run: {
        id: '1',
        attempt: 2,
        event: 'merge_group',
        workflow: 'Backend',
        headSha: 'abcdef0123456789',
        base: 'main',
      },
      frameworks: {
        vitest: measure({ selected_tests: [] }, parseJunit(vitestXml)),
        playwright: plannerErrorRun(
          { error: 'no plan', exitCode: 124, stderrTail: 'timed out\nafter 180s' },
          parseJunit(playwrightXml),
        ),
        web: measure(
          {
            fallback_triggered: true,
            fallback_reason: 'setup is dynamic',
            warnings: [{ type: 'vitest-setup-dynamic', file: 'vitest.config.mts', line: 90 }],
          },
          parseJunit(vitestXml),
        ),
      },
    })
    expect(text).toContain('merge_group, attempt 2')
    expect(text).toContain('| vitest | 0 / 2 | 0.1 of 0.1 | 1 | 0 |')
    expect(text).toContain('full suite (planner error), exit 124: no plan')
    expect(text).toContain('timed out\nafter 180s')
    expect(text).toContain('(full-suite fallback: setup is dynamic)')
    expect(text).toContain('- `vitest-setup-dynamic` at `vitest.config.mts:90`')
    expect(text).toContain('- `backend/a.test.mts`')
    expect(text).toContain('**playwright planned failures**')
  })

  it('writes the report from downloaded artifacts and tolerates a missing plan', () => {
    const root = tempRoot()
    mkdirSync(join(root, 'junit/backend-junit-shard-1'), { recursive: true })
    mkdirSync(join(root, 'junit/backend-junit-shard-2'), { recursive: true })
    mkdirSync(join(root, 'junit/playwright-junit-shard-1'), { recursive: true })
    writeFileSync(join(root, 'junit/backend-junit-shard-2/test-report.junit.xml'), vitestXml)
    writeFileSync(join(root, 'junit/backend-junit-shard-1/test-report.junit.xml'), vitestXml)
    writeFileSync(join(root, 'junit/playwright-junit-shard-1/test-report.junit.xml'), playwrightXml)
    writeFileSync(
      join(root, 'vitest.json'),
      JSON.stringify({ selected_tests: ['backend/a.test.mts'] }),
    )
    stubEnv({
      JUNIT_DIR: join(root, 'junit'),
      VITEST_PLAN: join(root, 'vitest.json'),
      PLAYWRIGHT_PLAN: join(root, 'missing.json'),
      OUT_DIR: join(root, 'out'),
      GITHUB_STEP_SUMMARY: join(root, 'summary.md'),
      SOURCE_RUN_ID: '7',
      SOURCE_ATTEMPT: '3',
      SOURCE_EVENT: 'merge_group',
      SOURCE_WORKFLOW: 'Backend',
      HEAD_SHA: 'abc',
      BASE_REF: 'main',
    })
    main(settings())
    const report = JSON.parse(readFileSync(join(root, 'out/test-plan-shadow.json'), 'utf8'))
    expect(report.frameworks.vitest.misses).toEqual([])
    expect(report.frameworks.playwright).toMatchObject({
      fallbackReason: 'full suite (planner error)',
      savedSeconds: 0,
      misses: [],
      plannerError: { exitCode: null, stderrTail: '' },
    })
    expect(report.frameworks.playwright.plannerError.error).toBeTruthy()
    expect(report.run).toMatchObject({ attempt: 3, event: 'merge_group' })
    expect(readFileSync(join(root, 'summary.md'), 'utf8')).toContain('Test plan shadow')
  })

  it('records the exit code and stderr tail of a planner that wrote no JSON', () => {
    const root = tempRoot()
    mkdirSync(join(root, 'junit/backend-junit'), { recursive: true })
    writeFileSync(join(root, 'junit/backend-junit/r.xml'), vitestXml)
    writeFileSync(join(root, 'vitest.json'), '')
    writeFileSync(join(root, 'vitest.json.exit'), '124\n')
    const stderr = Array.from({ length: 30 }, (_, index) => `line ${index}`).join('\n')
    writeFileSync(join(root, 'vitest.json.stderr'), `${stderr}\n`)
    stubEnv({
      JUNIT_DIR: join(root, 'junit'),
      VITEST_PLAN: join(root, 'vitest.json'),
      OUT_DIR: join(root, 'out'),
    })
    main(settings())
    const report = JSON.parse(readFileSync(join(root, 'out/test-plan-shadow.json'), 'utf8'))
    expect(report.frameworks.vitest.plannerError.exitCode).toBe(124)
    expect(report.frameworks.vitest.plannerError.stderrTail.split('\n')).toEqual(
      Array.from({ length: 20 }, (_, index) => `line ${index + 10}`),
    )
  })

  it('skips a framework whose area uploaded no reports', () => {
    const root = tempRoot()
    mkdirSync(join(root, 'junit/tooling-junit'), { recursive: true })
    writeFileSync(join(root, 'junit/tooling-junit/report.xml'), vitestXml)
    stubEnv({ JUNIT_DIR: join(root, 'junit'), OUT_DIR: join(root, 'out') })
    main(settings())
    const report = JSON.parse(readFileSync(join(root, 'out/test-plan-shadow.json'), 'utf8'))
    expect(Object.keys(report.frameworks)).toEqual(['vitest'])
    expect(report.frameworks.vitest.plannerError.error).toBeTruthy()
  })

  it('ignores reports the plan does not cover', () => {
    const root = tempRoot()
    mkdirSync(join(root, 'junit/storybook-browser-junit'), { recursive: true })
    mkdirSync(join(root, 'junit/playwright-credentialed-junit'), { recursive: true })
    writeFileSync(join(root, 'junit/storybook-browser-junit/r.xml'), vitestXml)
    writeFileSync(join(root, 'junit/playwright-credentialed-junit/r.xml'), playwrightXml)
    stubEnv({ JUNIT_DIR: join(root, 'junit'), OUT_DIR: join(root, 'out') })
    main(settings())
    const report = JSON.parse(readFileSync(join(root, 'out/test-plan-shadow.json'), 'utf8'))
    expect(report.frameworks).toEqual({})
  })

  it('records an unreadable download directory as an error instead of throwing', () => {
    const root = tempRoot()
    stubEnv({ JUNIT_DIR: join(root, 'absent'), OUT_DIR: join(root, 'out') })
    main(settings())
    const report = JSON.parse(readFileSync(join(root, 'out/test-plan-shadow.json'), 'utf8'))
    expect(report.frameworks.report.error).toBeTruthy()
    expect(report.run).toEqual({
      id: '',
      attempt: 1,
      event: '',
      workflow: '',
      headSha: '',
      base: '',
    })
  })
})

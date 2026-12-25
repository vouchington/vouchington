import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it, onTestFinished } from 'vitest'

import { decodeSelection } from './selection.mts'

const script = fileURLToPath(new URL('publish.mts', import.meta.url))

const plans = {
  vitest: JSON.stringify({
    fallback_triggered: false,
    selected_tests: [
      { test_file: 'web/a.test.tsx', targets: [{ runner: 'vitest', project: 'web' }] },
    ],
  }),
  playwright: JSON.stringify({
    fallback_triggered: false,
    selected_tests: [{ test_file: 'playwright/tests/a.spec.mts' }],
  }),
}

// A directory where the plan file belongs makes the real read fail without a huge fixture.
// The string 'directory' asks for that in place of the plan.
function publish(contents: { vitest: string; playwright: string }) {
  const directory = mkdtempSync(join(tmpdir(), 'test-plan-publish-'))
  onTestFinished(() => rmSync(directory, { recursive: true }))
  for (const [framework, text] of Object.entries(contents)) {
    const path = join(directory, `${framework}.json`)
    if (text === 'directory') mkdirSync(path)
    else writeFileSync(path, text)
    writeFileSync(join(directory, `${framework}.metrics`), '{"wallTimeMs":5,"exitCode":0}')
  }
  const output = join(directory, 'output')
  const reportPath = join(directory, 'report.json')
  writeFileSync(output, '')
  const { status, stderr } = spawnSync(process.execPath, [script], {
    encoding: 'utf8',
    env: { PLANS_DIR: directory, GITHUB_OUTPUT: output, REPORT_PATH: reportPath },
  })
  expect({ status, stderr: status === 0 ? '' : stderr }).toEqual({ status: 0, stderr: '' })
  const outputs = Object.fromEntries(
    readFileSync(output, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map(line => {
        const separator = line.indexOf('=')
        return [line.slice(0, separator), decodeSelection(line.slice(separator + 1))]
      }),
  )
  const { frameworks } = JSON.parse(readFileSync(reportPath, 'utf8'))
  return { outputs, frameworks }
}

describe('test plan publishing', () => {
  it.each([
    ['a plan that cannot be read', 'directory', /^plan could not be read: EISDIR/],
    ['a truncated plan', plans.vitest.slice(0, 40), /JSON/],
  ])('runs only Vitest in full for %s', (_, vitest, reason) => {
    const { outputs, frameworks } = publish({ vitest, playwright: plans.playwright })

    // A missing output requests the full suite, while [] would request no tests.
    expect(outputs).toEqual({
      playwright: ['playwright/tests/a.spec.mts'],
      'playwright-credentialed': [],
    })
    expect(frameworks.vitest).toMatchObject({
      fallback: true,
      selectionMode: 'unavailable',
      selectedBySuite: null,
      executionReason: expect.stringMatching(reason),
      fallbackReason: expect.stringMatching(reason),
    })
    expect(frameworks.playwright).toMatchObject({ fallback: false, executionReason: null })
  })

  it('runs only Playwright in full when its plan cannot be read', () => {
    const { outputs, frameworks } = publish({ vitest: plans.vitest, playwright: 'directory' })

    expect(outputs['web']).toEqual(['web/a.test.tsx'])
    expect(Object.keys(outputs).filter(name => name.startsWith('playwright'))).toEqual([])
    expect(frameworks.playwright).toMatchObject({
      fallback: true,
      selectedBySuite: null,
      executionReason: expect.stringMatching(/^plan could not be read: EISDIR/),
    })
    expect(frameworks.vitest).toMatchObject({ fallback: false, executionReason: null })
  })
})

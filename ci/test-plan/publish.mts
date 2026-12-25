import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { describePlan } from './report.mts'
import {
  encodeSelection,
  playwrightSelection,
  vitestSelection,
  vitestSuites,
} from './selection.mts'

const plans = process.env['PLANS_DIR']!
const output = process.env['GITHUB_OUTPUT']!

function readOptional(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
    return undefined
  }
}

// A plan that cannot be read, such as one past Node's string limit, is a planning problem for its
// framework alone. A metrics file that cannot be read or parsed still ends the job.
function readPlan(path: string): { plan?: string | undefined; readError?: string } {
  try {
    return { plan: readOptional(path) }
  } catch (err) {
    return { readError: `plan could not be read: ${(err as Error).message}` }
  }
}

function publish(
  framework: string,
  full: boolean,
  selections: (text: string) => Array<[string, readonly string[]]>,
) {
  const { plan, readError } = readPlan(join(plans, `${framework}.json`))
  const rawMetrics = readOptional(join(plans, `${framework}.metrics`))
  const metrics =
    rawMetrics === undefined
      ? null
      : (JSON.parse(rawMetrics) as {
          wallTimeMs: number
          exitCode: number
        })
  let selectedBySuite: Record<string, number> | null = null
  let executionReason: string | null = null
  try {
    if (full) throw new Error(`${framework}:full label`)
    if (readError !== undefined) throw new Error(readError)
    if (plan === undefined) {
      throw new Error(metrics ? `planner exited with code ${metrics.exitCode}` : 'plan unavailable')
    }
    const entries = selections(plan)
    const lines = entries.map(([suite, files]) => `${suite}=${encodeSelection(files)}\n`).join('')
    // GitHub approximates its 1 MiB per-job output limit using UTF-16. Leave room for Playwright
    // and the output names. Missing outputs deliberately request the full suite.
    if (lines.length > 400_000) throw new Error('test selection exceeds the job output budget')
    appendFileSync(output, lines)
    selectedBySuite = {}
    for (const [suite, files] of entries) {
      selectedBySuite[suite] = files.length
      console.log(`${suite}: ${files.length} selected files`)
    }
  } catch (err) {
    executionReason = err instanceof Error ? err.message : String(err)
    console.warn(`${framework}: full suite (${executionReason})`)
  }
  return { plan, metrics, selectedBySuite, executionReason }
}

const vitest = publish('vitest', process.env['VITEST_FULL'] === 'true', text => {
  const selection = vitestSelection(text)
  const suites = [...Object.values(vitestSuites), 'storybook-node', 'storybook-browser'] as const
  return suites.map(suite => [suite, selection.get(suite) ?? []])
})
const playwright = publish('playwright', process.env['PLAYWRIGHT_FULL'] === 'true', text => [
  ['playwright', playwrightSelection(text)],
  ['playwright-credentialed', playwrightSelection(text, 'credentialed')],
])

const report = {
  run: {
    id: process.env['GITHUB_RUN_ID'],
    attempt: Number(process.env['GITHUB_RUN_ATTEMPT']),
    event: process.env['GITHUB_EVENT_NAME'],
    workflow: process.env['GITHUB_WORKFLOW'],
    headSha: process.env['GITHUB_SHA'],
    base: process.env['BASE_SHA'],
  },
  frameworks: {
    vitest: describePlan(
      vitest.plan,
      vitest.metrics,
      vitest.selectedBySuite,
      vitest.executionReason,
    ),
    playwright: describePlan(
      playwright.plan,
      playwright.metrics,
      playwright.selectedBySuite,
      playwright.executionReason,
    ),
  },
}
writeFileSync(process.env['REPORT_PATH']!, `${JSON.stringify(report)}\n`)

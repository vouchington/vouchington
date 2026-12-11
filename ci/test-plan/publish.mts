import { appendFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  encodeSelection,
  playwrightSelection,
  vitestSelection,
  vitestSuites,
} from './selection.mts'

const plans = process.env['PLANS_DIR']!
const output = process.env['GITHUB_OUTPUT']!

function publish(framework: string, selections: () => Array<[string, readonly string[]]>): void {
  try {
    const entries = selections()
    const lines = entries.map(([suite, files]) => `${suite}=${encodeSelection(files)}\n`)
    // GitHub approximates its 1 MiB per-job output limit using UTF-16. Leave room for Playwright
    // and the output names. Missing outputs deliberately request the full suite.
    if (lines.join('').length > 400_000)
      throw new Error('test selection exceeds the job output budget')
    appendFileSync(output, lines.join(''))
    for (const [suite, files] of entries) console.log(`${suite}: ${files.length} selected files`)
  } catch (err) {
    console.warn(`${framework}: full suite (${err instanceof Error ? err.message : String(err)})`)
  }
}

if (process.env['VITEST_FULL'] === 'true') {
  console.log('Vitest: full suite (vitest:full)')
} else {
  publish('Vitest', () => {
    const selection = vitestSelection(readFileSync(join(plans, 'vitest.json'), 'utf8'))
    const suites = [...Object.values(vitestSuites), 'storybook-node', 'storybook-browser'] as const
    return suites.map(suite => [suite, selection.get(suite) ?? []])
  })
}

if (process.env['PLAYWRIGHT_FULL'] === 'true') {
  console.log('Playwright: full suite (playwright:full)')
} else {
  publish('Playwright', () => [
    ['playwright', playwrightSelection(readFileSync(join(plans, 'playwright.json'), 'utf8'))],
  ])
}

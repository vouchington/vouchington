import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

type Framework = 'vitest' | 'playwright'
type PlanJson = {
  selected_tests?: Array<string | { test_file: string }>
  fallback_triggered?: boolean
}
export type FrameworkPlan = { fallback: boolean; files: string[] }
export type MainPlan = {
  sha: string
  before: string
  frameworks: Record<Framework, FrameworkPlan>
}

const frameworks: Framework[] = ['vitest', 'playwright']
const everyFile: FrameworkPlan = { fallback: true, files: [] }

/** A push that created the branch has an all-zero or missing `before`, so there is nothing to diff. */
export function hasUsableBefore(before: string): boolean {
  return /^[0-9a-f]{40}$/.test(before) && !/^0+$/.test(before)
}

/**
 * One framework's plan as `{fallback, files}` with repo-root-relative paths. A missing or
 * unparseable plan (the planner failed or timed out) and a plan that fell back both mean every file.
 */
export function framework(planText: string | undefined): FrameworkPlan {
  if (planText === undefined) return everyFile
  let plan: PlanJson
  try {
    plan = JSON.parse(planText) as PlanJson
  } catch {
    return everyFile
  }
  if (plan.fallback_triggered !== false) return everyFile
  const files = (plan.selected_tests ?? []).map(test =>
    (typeof test === 'string' ? test : test.test_file).replace(/^\.\//, ''),
  )
  return { fallback: false, files: [...new Set(files)].toSorted() }
}

export function assemble(
  sha: string,
  before: string,
  readPlan: (name: Framework) => string | undefined,
): MainPlan {
  const usable = hasUsableBefore(before)
  return {
    sha,
    before,
    frameworks: {
      vitest: usable ? framework(readPlan('vitest')) : everyFile,
      playwright: usable ? framework(readPlan('playwright')) : everyFile,
    },
  }
}

function readOptional(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return undefined
  }
}

if (import.meta.main) {
  const plansDir = process.env['PLANS_DIR'] ?? ''
  const outFile = process.env['OUT_FILE'] ?? ''
  if (!outFile) throw new Error('OUT_FILE is required')
  const plan = assemble(process.env['SHA'] ?? '', process.env['BEFORE_SHA'] ?? '', name =>
    readOptional(join(plansDir, `${name}.json`)),
  )
  mkdirSync(dirname(outFile), { recursive: true })
  writeFileSync(outFile, `${JSON.stringify(plan, null, 2)}\n`)
  console.log(
    `test-plan-main ${plan.sha}: ${frameworks.map(name => `${name} ${plan.frameworks[name].fallback ? 'fallback' : `${plan.frameworks[name].files.length} files`}`).join(', ')}`,
  )
}

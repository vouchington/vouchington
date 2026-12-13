import { readPlanCaptureFile } from '@vouchington/explain-plan'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

export type Source = { fileName: string; source: string }
export type CapturedResult = { name: string; query_text: string; scenario_id: string }

const REPO_ROOT = resolve(import.meta.dirname, '..')
const OUTPUT_DIR = join(REPO_ROOT, 'backend/scripts/explain-analyze/output')
const RUNTIME_ROOTS = [
  'backend/services',
  'backend/modules',
  'backend/workers',
  'backend/data-stores',
]

export function trackedRuntimeSources(root = REPO_ROOT): Source[] {
  const files = execFileSync('git', ['ls-files', '-z', '--', ...RUNTIME_ROOTS], {
    cwd: root,
    maxBuffer: 16 * 1024 * 1024,
  })
    .toString()
    .split('\0')
    .filter(Boolean)
    .filter(
      file =>
        /\.(?:ts|mts|tsx|js)$/.test(file) &&
        !/(?:\.test\.|\/__tests__\/|\/test-helpers\/|\/migration-runner\/)/.test(file) &&
        !/^backend\/data-stores\/psql\/explain-(?:analyze|prepared)\.mts$/.test(file),
    )
  return files.map(fileName => ({
    fileName,
    source: readFileSync(join(root, fileName), 'utf8'),
  }))
}

export function latestResultsPath(): string {
  const latest = readdirSync(OUTPUT_DIR)
    .filter(name => /^capture-.*\.json$/.test(name))
    .toSorted()
    .at(-1)
  if (!latest) throw new Error('No EXPLAIN results found; run explain:run or pass a results path')
  return join(OUTPUT_DIR, latest)
}

export async function readCompletedExplainResults(
  resultsPath: string,
  expectedScenarioIds: readonly string[],
): Promise<CapturedResult[]> {
  const { passes, completed_scenario_ids: completedScenarioIds } =
    await readPlanCaptureFile(resultsPath)
  const results = passes[0]
  if (
    passes.length !== 2 ||
    !results.every(
      (result): result is typeof result & CapturedResult => typeof result.scenario_id === 'string',
    )
  )
    throw new Error(`Invalid EXPLAIN results: ${resultsPath}`)
  const completed = new Set(completedScenarioIds)
  const captured = new Set(results.map(result => result.scenario_id))
  if (
    completed.size !== expectedScenarioIds.length ||
    completedScenarioIds.length !== expectedScenarioIds.length ||
    expectedScenarioIds.some(id => !completed.has(id) || !captured.has(id)) ||
    [...captured].some(id => !completed.has(id))
  )
    throw new Error(`Incomplete EXPLAIN scenario artifact: ${resultsPath}`)
  return results
}

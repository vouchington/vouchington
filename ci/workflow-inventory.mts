import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { parse } from 'yaml'

import { trackedFiles } from './tracked-files.mts'
import type { OpsWorkflow } from './workflow-ops-policy.mts'

const workflowPathPattern = /^\.github\/workflows\/[^/]+\.ya?ml$/u
const smokePostgresScriptPath = '.github/workflows/initialize-smoke-test/prepare-postgres.sh'

export function loadWorkflowInventory(
  root: string,
  trackedPaths: readonly string[] = trackedFiles(root, ['.github/workflows']),
) {
  const trackedWorkflowPaths = trackedPaths
    .filter(path => path.startsWith('.github/workflows/'))
    .toSorted()
  const paths = trackedWorkflowPaths.filter(path => workflowPathPattern.test(path))

  const scripts = trackedWorkflowPaths.filter(
    path =>
      path === smokePostgresScriptPath ||
      (path.startsWith('.github/workflows/ci-detect-changes/') && path.endsWith('.sh')),
  )
  const sources: Record<string, string> = {}
  const documents: Record<string, OpsWorkflow> = {}
  for (const path of paths) {
    const source = readFileSync(join(root, path), 'utf8')
    sources[path] = source
    documents[path] = parse(source) as OpsWorkflow
  }
  if (paths.length > 0) {
    for (const path of scripts) sources[path] = readFileSync(join(root, path), 'utf8')
  }
  return { trackedWorkflowPaths, paths, sources, documents }
}

export type WorkflowInventory = ReturnType<typeof loadWorkflowInventory>

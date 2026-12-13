#!/usr/bin/env node

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { parse as parseYaml } from 'yaml'

import { loadWorkflowInventory, type WorkflowInventory } from './workflow-inventory.mts'
import { postgresWorkflowPolicyViolations, type CiPathFilters } from './workflow-ops-policy.mts'
import { prRevisionPairViolations } from './workflow-revision-policy.mts'
import { workflowScriptOwnershipViolations } from './workflow-script-ownership-policy.mts'

export function checkWorkflowOpsPolicy(
  root: string,
  { paths, sources, documents }: WorkflowInventory,
): string[] {
  if (paths.length === 0) return ['No tracked workflows found for workflow ops policy']

  const filters = parseYaml(
    readFileSync(join(root, '.github/ci-path-filters.yml'), 'utf8'),
  ) as CiPathFilters

  return [
    ...postgresWorkflowPolicyViolations(sources, documents),
    ...prRevisionPairViolations(documents, sources),
    ...workflowScriptOwnershipViolations(documents, filters),
  ]
}

/* v8 ignore start -- direct-execution entry; required static CI scan, not a test suite. */
if (import.meta.main) {
  try {
    const args = process.argv.slice(2)
    if (args.length > 1) throw new Error('Usage: node ci/check-workflow-ops-policy.mts [root]')
    const root = args[0] ?? process.cwd()
    const violations = checkWorkflowOpsPolicy(root, loadWorkflowInventory(root))
    if (violations.length > 0) {
      console.error(violations.join('\n'))
      process.exitCode = 1
    } else {
      console.log('Workflow ops policies passed.')
    }
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err))
    process.exitCode = 1
  }
}
/* v8 ignore stop */

import { loadWorkflowInventory, type WorkflowInventory } from './workflow-inventory.mts'
import {
  workflowCallSecretViolations,
  workflowSafetyViolations,
  type SafetyWorkflow,
} from './workflow-safety-policy.mts'

export function checkWorkflowSafetyPolicy({
  paths,
  sources,
  documents,
}: WorkflowInventory): string[] {
  if (paths.length === 0) return ['No workflows found for workflow safety policy']
  const violations: string[] = []
  for (const path of paths) {
    const workflow: SafetyWorkflow = documents[path]!
    // Dynamic shard counts make matrix analysis advisory. Keep the actual runner static.
    for (const [id, job] of Object.entries(workflow.jobs ?? {})) {
      const runner = job['runs-on']
      if (job.uses !== undefined) {
        if (runner !== undefined) violations.push(`${path}#${id}: delegate cannot set runs-on`)
      } else if (typeof runner !== 'string' || runner.includes('${{')) {
        violations.push(`${path}#${id}: runs-on must be a literal label`)
      }
    }
    violations.push(...workflowSafetyViolations(path, sources[path]!, workflow))
  }
  return [
    ...violations,
    ...workflowCallSecretViolations(
      documents as Parameters<typeof workflowCallSecretViolations>[0],
    ),
  ]
}

if (import.meta.main) {
  const violations = checkWorkflowSafetyPolicy(
    loadWorkflowInventory(process.argv[2] ?? process.cwd()),
  )
  if (violations.length > 0) {
    console.error(violations.join('\n'))
    process.exitCode = 1
  }
}

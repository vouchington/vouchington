import { trackedFiles } from './tracked-files.mts'
import { loadWorkflowInventory } from './workflow-inventory.mts'
import { checkWorkflowSafetyPolicy } from './check-workflow-safety-policy.mts'
import { checkAgentWorkflowDocs } from './check-agent-workflow-doc-policy.mts'
import { checkKnipDependencyPolicy } from './check-knip-dependency-policy.mts'
import { checkPostgresOrderingPolicy } from './check-postgres-ordering-policy.mts'
import { checkThinRouteCoverage } from './check-thin-route-coverage.mts'
import { checkWorkerSecretExemptPaths } from './check-worker-secret-exempt-paths.mts'
import { checkWorkflowArtifactPolicy } from './check-workflow-artifact-policy.mts'
import { checkWorkflowOpsPolicy } from './check-workflow-ops-policy.mts'
import { checkBuildWebTargetsContractPolicy } from './check-build-web-targets-contract-policy.mts'
import { checkScheduledPromptIndexPolicy } from './check-scheduled-prompt-index-policy.mts'
import { checkWorkflowCachePnpmPolicy } from './check-workflow-cache-pnpm-policy.mts'
import { checkWorkflowAreaCoveragePolicy } from './check-workflow-area-coverage-policy.mts'
import { checkVitestProjectCommandPolicy } from './check-vitest-project-command-policy.mts'
import { checkVitestReporterPolicy } from './check-vitest-reporter-policy.mts'
import { buildToolingVitestArgs } from './tooling-test-runner.mts'
import { checkEmailCopyRegistry } from './check-email-copy-registry.mts'
import { checkWorkflowTestActionRefs } from './check-workflow-test-action-refs.mts'
import { checkExplainDomainLayout } from './check-explain-domain-layout.mts'
import { checkWorkflowCheckoutPolicy } from './check-workflow-checkout-policy.mts'
import { checkWorkflowValkeyPolicy } from './check-workflow-valkey-policy.mts'
import { checkRouteSweepInventory } from './check-route-sweep-inventory.mts'

/** Run live repository policies once in the dedicated static CI job. */
export async function checkRepositoryPolicyScans(root: string): Promise<void> {
  checkKnipDependencyPolicy(root)
  checkWorkflowArtifactPolicy(root)
  await checkPostgresOrderingPolicy(root)

  const toolingWorkflowProjectNames = buildToolingVitestArgs(['--workflow-projects']).filter(
    (_argument, index, args) => args[index - 1] === '--project',
  )
  const workflows = loadWorkflowInventory(root)
  const actionPaths = trackedFiles(root, ['.github/actions'])
  const violations = [
    ...checkWorkflowSafetyPolicy(workflows),
    ...checkWorkflowOpsPolicy(root, workflows),
    ...checkWorkflowAreaCoveragePolicy(root),
    ...checkVitestProjectCommandPolicy(root, toolingWorkflowProjectNames),
    ...checkVitestReporterPolicy(root),
    ...checkAgentWorkflowDocs(root),
    ...checkThinRouteCoverage(root),
    ...checkWorkerSecretExemptPaths(root),
    ...checkBuildWebTargetsContractPolicy(root),
    ...checkScheduledPromptIndexPolicy(root),
    ...checkWorkflowCachePnpmPolicy(root),
    ...checkEmailCopyRegistry(root),
    ...checkWorkflowTestActionRefs(root),
    ...checkExplainDomainLayout(root),
    ...checkWorkflowCheckoutPolicy(root, workflows, actionPaths),
    ...checkWorkflowValkeyPolicy(root, workflows),
    ...checkRouteSweepInventory(root),
  ]
  if (violations.length > 0) {
    throw new Error(violations.join('\n'))
  }
}

if (import.meta.main) await checkRepositoryPolicyScans(process.cwd())

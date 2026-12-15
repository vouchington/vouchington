import { checkWorkspaceRootCoverage } from './workspace-root-coverage.mts'
import { checkBoundedWorkTunables } from './bounded-work-tunables.mts'
import {
  workTunableAllowlist,
  workTunableAllowlistFile,
} from './bounded-work-tunables-allowlist.mts'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import type { DeclaredConfig } from 'no-mistakes'

import type { SharedContext } from 'vouchington-tooling/shared-context'
import { checkGhaWorkspacePolicy } from 'vouchington-tooling/gha-workspace-policy'
import { initSqlAst } from 'vouchington-tooling/sql-ast'
import { checkMigrationTables } from './migration-table-policy.mts'
import { checkUuidv7CreatedAtDdl } from './uuidv7-created-at-ddl-guard.mts'
import { checkModerationHistoryGuard } from './moderation-history-guard.mts'
import { checkRouteAdminSurfaceGuard } from './route-admin-surface-guard.mts'
import { checkFiniteEnumRippleGuard } from './finite-enum-ripple-guard.mts'
import { checkSchemaDocDriftGuard } from './schema-doc-drift-guard.mts'
import { checkClientParityMatrixGuard } from './client-parity-matrix-guard.mts'
import { checkGhApiShellQuoting } from './gh-api-shell-quoting-guard.mts'
import { checkMiseGithubTokenGuard } from './mise-github-token-guard.mts'
import { checkLivingDocsPinGuard } from './living-docs-pin-guard.mts'
import { checkMonetaryContracts } from './monetary-contract-guard.mts'
import { checkCanonicalChildLinks } from 'vouchington-tooling/markdown-canonical-children'
import { SPLIT_PARENT_PATHS } from './split-markdown-parents.mts'
import { checkLifecycleScenarioContract } from './lifecycle-scenario-contract.mts'
import { checkLocalLlmEndpointPolicyContract } from './local-llm-endpoint-policy-contract.mts'
import { checkPostPublicationReaderInventory } from './post-publication-reader-inventory.mts'
import { checkPostPublicationWriterInventory } from './post-publication-writer-inventory.mts'
import { checkPublicSourceLiterals } from './public-source-literals.mts'
import {
  checkWebIdRouteSegments,
  webIdRouteSegmentAllowlistFile,
} from './web-id-route-segment-guard.mts'

type RepoFilePolicyOptions = {
  /** Resolved once by the entry point so nothing reachable from tests reads the live config. */
  declaredConfig: DeclaredConfig
  remaining?: () => number
}

export async function checkRepoFilePolicy(
  ctx: SharedContext,
  options: RepoFilePolicyOptions,
): Promise<{ errors: string[] }> {
  await initSqlAst()
  const errors: string[] = []

  if (!ctx.isInsideGitRepo) {
    errors.push(`::error::${ctx.repoRoot} is not inside a git repository`)
    return { errors }
  }

  const trackedFiles = ctx.trackedFiles.filter(file => existsSync(join(ctx.repoRoot, file)))
  const trackedFileSet = ctx.trackedFileSet
  const config = options.declaredConfig
  errors.push(...(await checkWorkspaceRootCoverage(ctx.repoRoot, ctx.trackedFiles, config)))
  errors.push(
    ...checkBoundedWorkTunables(
      ctx.repoRoot,
      trackedFiles,
      trackedFileSet.has(workTunableAllowlistFile) ? workTunableAllowlist : [],
      options.remaining,
    ),
  )

  checkMigrationTables(ctx.repoRoot, trackedFiles, errors)
  await checkMonetaryContracts(ctx.repoRoot, trackedFiles, errors, ctx.readTrackedFile)
  errors.push(...checkCanonicalChildLinks(ctx, { parents: SPLIT_PARENT_PATHS }).errors)
  await checkUuidv7CreatedAtDdl(ctx.repoRoot, trackedFiles, errors)
  await checkModerationHistoryGuard(ctx.repoRoot, trackedFiles, errors)
  checkRouteAdminSurfaceGuard(ctx.repoRoot, trackedFileSet, errors, options.remaining)
  checkFiniteEnumRippleGuard(ctx, errors, trackedFiles)
  checkSchemaDocDriftGuard(ctx.repoRoot, trackedFiles, errors, ctx.readTrackedFile)
  checkClientParityMatrixGuard(ctx.repoRoot, trackedFiles, errors)
  checkLifecycleScenarioContract(ctx.repoRoot, trackedFiles, errors)
  checkLocalLlmEndpointPolicyContract(ctx.repoRoot, trackedFiles, errors)
  const readerErrors = checkPostPublicationReaderInventory(ctx)
  const remainingErrors: string[] = []
  checkPostPublicationWriterInventory(ctx, remainingErrors)
  checkGhApiShellQuoting(ctx.repoRoot, trackedFiles, remainingErrors)
  checkMiseGithubTokenGuard(ctx.repoRoot, trackedFiles, remainingErrors)
  const ghaWorkspacePolicy = await checkGhaWorkspacePolicy(ctx, {
    workflowDirectories: ['.github/workflows', 'ci/no-mistakes-workflows'],
  })
  remainingErrors.push(...ghaWorkspacePolicy.errors)
  checkLivingDocsPinGuard(ctx.repoRoot, trackedFiles, remainingErrors)
  remainingErrors.push(...(await checkPublicSourceLiterals(ctx)).errors)
  if (trackedFileSet.has(webIdRouteSegmentAllowlistFile))
    checkWebIdRouteSegments(trackedFiles, remainingErrors)
  return { errors: [...errors, ...readerErrors, ...remainingErrors] }
}

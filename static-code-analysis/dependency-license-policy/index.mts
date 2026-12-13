import { mkdtempDisposableSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  collectPnpmLicenseReport,
  type PnpmLicenseReport,
} from 'vouchington-tooling/dependency-license-policy'
import type { SharedContext } from 'vouchington-tooling/shared-context'

import { dependencyLicensePolicy } from './policy.mts'

export async function checkDependencyLicensePolicy(
  ctx: SharedContext,
  dependencies: {
    check: (options: {
      root: string
      only: string[]
    }) => Promise<{ rules: readonly { message: string }[] }>
    collectPnpmLicenseReport?: (repoRoot: string) => PnpmLicenseReport | Promise<PnpmLicenseReport>
  },
): Promise<{ errors: string[] }> {
  if (!ctx.isInsideGitRepo) {
    return { errors: [`::error::${ctx.repoRoot} is not inside a git repository`] }
  }

  const collect = dependencies.collectPnpmLicenseReport ?? collectPnpmLicenseReport
  let report: PnpmLicenseReport
  try {
    report = await collect(ctx.repoRoot)
  } catch (err) {
    return {
      errors: [
        `::error::dependency-license-policy: failed to collect the pnpm license report: ${
          err instanceof Error ? err.message : String(err)
        }`,
      ],
    }
  }

  using scratch = mkdtempDisposableSync(join(tmpdir(), 'voucha-licenses-'))
  const rule = 'dependency-license-policy'
  const rules = [{ rule, scope: 'repository', options: dependencyLicensePolicy }]
  writeFileSync(join(scratch.path, dependencyLicensePolicy.inputPath), JSON.stringify(report))
  writeFileSync(join(scratch.path, '.no-mistakes.yml'), JSON.stringify({ rules }))
  const findings = await dependencies.check({ root: scratch.path, only: [rule] })
  return { errors: findings.rules.map(finding => `::error::${rule}: ${finding.message}`) }
}

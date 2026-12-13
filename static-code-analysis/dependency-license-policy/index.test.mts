import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { PnpmLicenseReport } from 'vouchington-tooling/dependency-license-policy'

import { checkDependencyLicensePolicy } from './index.mts'

const insideGitRepoCtx = {
  isInsideGitRepo: true,
  readTrackedFile: () => null,
  repoRoot: '/repo',
  trackedFileSet: new Set<string>(),
  trackedFiles: [],
}

describe('checkDependencyLicensePolicy', () => {
  it('returns an error when the repo root is not a git repository', async () => {
    const result = await checkDependencyLicensePolicy(
      {
        ...insideGitRepoCtx,
        isInsideGitRepo: false,
      },
      { check: async () => ({ rules: [] }) },
    )
    expect(result.errors).toHaveLength(1)
    expect(result.errors[0]).toContain('is not inside a git repository')
  })

  it('passes the collected report and configured rule to the checker and formats its diagnostics', async () => {
    const report: PnpmLicenseReport = {
      'GPL-3.0-only': [{ name: 'copyleft-lib', versions: ['2.0.0'] }],
    }
    const result = await checkDependencyLicensePolicy(insideGitRepoCtx, {
      collectPnpmLicenseReport: () => report,
      check: async ({ root, only }) => {
        expect(only).toEqual(['dependency-license-policy'])
        expect(JSON.parse(readFileSync(join(root, 'licenses.json'), 'utf8'))).toEqual(report)
        expect(JSON.parse(readFileSync(join(root, '.no-mistakes.yml'), 'utf8'))).toMatchObject({
          rules: [
            {
              rule: 'dependency-license-policy',
              scope: 'repository',
              options: {
                inputPath: 'licenses.json',
                rejectCustomLicenseReferences: true,
                exactExceptionRequirements: true,
                allowDeprecatedLicenseIds: true,
              },
            },
          ],
        })
        return { rules: [{ message: 'copyleft-lib@2.0.0 uses GPL-3.0-only' }] }
      },
    })
    expect(result.errors).toEqual([
      '::error::dependency-license-policy: copyleft-lib@2.0.0 uses GPL-3.0-only',
    ])
  })

  it('surfaces a collection failure as a check error instead of throwing', async () => {
    const result = await checkDependencyLicensePolicy(insideGitRepoCtx, {
      check: async () => ({ rules: [] }),
      collectPnpmLicenseReport: () => {
        throw new Error('pnpm not found')
      },
    })
    expect(result.errors).toHaveLength(1)
    expect(result.errors[0]).toContain('failed to collect the pnpm license report')
    expect(result.errors[0]).toContain('pnpm not found')
  })

  it('surfaces a rejected collection promise as a check error instead of throwing', async () => {
    const result = await checkDependencyLicensePolicy(insideGitRepoCtx, {
      check: async () => ({ rules: [] }),
      collectPnpmLicenseReport: () => Promise.reject(new Error('pnpm fetch aborted')),
    })
    expect(result.errors).toHaveLength(1)
    expect(result.errors[0]).toContain('failed to collect the pnpm license report')
    expect(result.errors[0]).toContain('pnpm fetch aborted')
  })

  it('passes on an empty report', async () => {
    const result = await checkDependencyLicensePolicy(insideGitRepoCtx, {
      check: async () => ({ rules: [] }),
      collectPnpmLicenseReport: () => ({}),
    })
    expect(result.errors).toEqual([])
  })
})

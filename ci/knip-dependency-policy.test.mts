import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import { checkKnipDependencyPolicy } from './check-knip-dependency-policy.mts'

import { foreignEvidenceFiles, ignoredDependencyImportPattern } from './knip-dependency-policy.mts'

describe('Knip extracted workflow evidence', () => {
  it.each(['tracked', 'missing', 'untracked'] as const)(
    'requires a readable tracked helper for %s evidence',
    async state => {
      const root = await mkdtemp(join(tmpdir(), 'knip-workflow-evidence-'))
      onTestFinished(() => rm(root, { recursive: true, force: true }))
      const files = new Map<string, string>()
      const workflow = '.github/workflows/example.yml'
      const allowed = new Map([
        [
          '.',
          [
            {
              dependency: 'example',
              evidenceFiles: [workflow],
              evidencePattern: /pnpm exec example/,
            },
          ],
        ],
      ])
      const workspaces = { '.': { ignoreDependencies: ['example'] } }
      const helper = '.github/workflows/example.sh'
      files.set('knip.jsonc', JSON.stringify({ workspaces }))
      files.set(
        workflow,
        'jobs:\n  tests:\n    steps:\n      - run: source "$GITHUB_WORKSPACE/.github/workflows/example.sh"\n',
      )
      files.set(helper, 'pnpm exec example\n')
      for (const [file, source] of files) {
        await mkdir(dirname(join(root, file)), { recursive: true })
        await writeFile(join(root, file), source)
      }
      execFileSync('git', ['init', '--quiet'], { cwd: root })
      execFileSync(
        'git',
        [
          'add',
          '--',
          ...[...files.keys()].filter(file => state !== 'untracked' || file !== helper),
        ],
        {
          cwd: root,
        },
      )
      if (state === 'missing') await unlink(join(root, helper))

      let errorMessage: string | null = null
      try {
        checkKnipDependencyPolicy(root, allowed)
      } catch (err) {
        if (!(err instanceof Error)) throw err
        errorMessage = err.message
      }
      const expectedError =
        state === 'tracked'
          ? null
          : state === 'missing'
            ? `Knip evidence script is missing: ${helper}`
            : `Knip evidence script must be tracked: ${helper}`
      expect(errorMessage).toBe(expectedError)
    },
  )
})

describe('Knip dependency policy predicates', () => {
  it('recognizes every import carrier for a documented out-of-graph edge', () => {
    const pattern = ignoredDependencyImportPattern('@services/classifier-runs')
    for (const source of [
      "import { run } from '@services/classifier-runs'",
      "import('@services/classifier-runs/subpath')",
      "require('@services/classifier-runs')",
      "import '@services/classifier-runs'",
    ]) {
      expect(pattern.test(source)).toBe(true)
    }
    expect(pattern.test("import '@services/classifier-runs-other'")).toBe(false)
  })

  it('escapes dotted package names and stops at the package boundary', () => {
    const pattern = ignoredDependencyImportPattern('@org/pkg.name')

    expect(pattern.test("import '@org/pkg.name'")).toBe(true)
    expect(pattern.test("import('@org/pkg.name/subpath')")).toBe(true)
    expect(pattern.test("import '@org/pkgXname'")).toBe(false)
    expect(pattern.test("import '@org/pkg.name-other'")).toBe(false)
  })
})

describe('Knip ignore evidence ownership', () => {
  const files = [
    'package.json',
    '.github/workflows/tests.yml',
    'backend/api/package.json',
    'backend/api/v1/route.mts',
    'backend/workers/ai/package.json',
    'backend/workers/ai/handler.mts',
    'ci/package.json',
    'ci/check.test.mts',
  ]
  const ignore = (workspace: string, evidenceFile: string) =>
    foreignEvidenceFiles(
      files,
      new Map([
        [
          workspace,
          [{ dependency: '@services/x', evidenceFiles: [evidenceFile], evidencePattern: /x/ }],
        ],
      ]),
    )

  it('rejects evidence from another workspace', () => {
    expect(ignore('backend/api', 'backend/workers/ai/handler.mts')).toEqual([
      'backend/api ignores @services/x with evidence from backend/workers/ai: backend/workers/ai/handler.mts',
    ])
  })

  it('rejects a root ignore with evidence from the ci workspace', () => {
    expect(ignore('.', 'ci/check.test.mts')).toEqual([
      '. ignores @services/x with evidence from ci: ci/check.test.mts',
    ])
  })

  it('accepts evidence from the ignoring workspace or a repository-level file', () => {
    expect(ignore('backend/api', 'backend/api/v1/route.mts')).toEqual([])
    expect(ignore('backend/api', '.github/workflows/tests.yml')).toEqual([])
    expect(ignore('.', 'package.json')).toEqual([])
  })
})

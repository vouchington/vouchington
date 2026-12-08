interface KnipWorkspaceConfig {
  ignoreDependencies?: string[]
}

export interface KnipConfig {
  ignoreDependencies?: string[]
  workspaces?: Record<string, KnipWorkspaceConfig>
}

export interface IgnoredDependencyEvidence {
  dependency: string
  evidenceFiles: readonly string[]
  evidencePattern: RegExp
}

export const PHANTOM_REFERENCE_FILE_NAME = 'knip-dependency-references.d.ts'

/** Only documented edges outside Knip's static package graph may be ignored. */
export const allowedWorkspaceIgnoreDependencies = new Map<
  string,
  readonly IgnoredDependencyEvidence[]
>([
  [
    '.',
    [
      {
        dependency: 'coverage-check',
        evidenceFiles: [
          '.github/workflows/explain-analyze.yml',
          '.github/workflows/tests-postgres-schema.yml',
        ],
        evidencePattern: /\bpnpm exec coverage-check\b/,
      },
      {
        dependency: 'tsrs',
        evidenceFiles: ['package.json'],
        evidencePattern: /"oxlint --type-aware\b/,
      },
      {
        // pnpm resolves a workspace's missing zod peer (openai, @anthropic-ai/sdk and
        // @modelcontextprotocol/sdk) from the root, so this one declaration keeps each SDK at one
        // instance. Nothing imports it; ci/openai-peer-resolution.test.mts enforces the result.
        dependency: 'zod',
        evidenceFiles: ['ci/openai-peer-resolution.test.mts'],
        evidencePattern: /\bsingleInstancePackages\b/,
      },
    ],
  ],
  [
    'ci',
    [
      {
        dependency: 'coverage-check',
        evidenceFiles: ['.github/workflows/tests-backend-unit.yml'],
        evidencePattern: /\.\/ci\/node_modules\/\.bin\/coverage-check\b/,
      },
    ],
  ],
  [
    'lambdas/image-resize',
    [
      {
        dependency: '@fontsource/inter',
        evidenceFiles: ['lambdas/image-resize/og/fonts.mts'],
        evidencePattern: /nodeRequire\.resolve\(`@fontsource\/inter/,
      },
      {
        dependency: '@types/react',
        evidenceFiles: ['lambdas/image-resize/og/render.mts'],
        evidencePattern: /@types\/react/,
      },
    ],
  ],
])

/**
 * Evidence must show the ignoring workspace itself using the dependency: a file owned by that
 * workspace (its nearest tracked package.json), or a repository-level file such as a workflow that
 * runs the workspace's binary. A file in another workspace only proves that workspace uses it.
 */
export function foreignEvidenceFiles(
  trackedFiles: readonly string[],
  allowed: ReadonlyMap<string, readonly IgnoredDependencyEvidence[]>,
): string[] {
  const packageDirs = trackedFiles.flatMap(path =>
    path.endsWith('/package.json') ? [path.slice(0, -'/package.json'.length)] : [],
  )
  const owner = (path: string) =>
    packageDirs.reduce(
      (deepest, dir) => (path.startsWith(`${dir}/`) && dir.length > deepest.length ? dir : deepest),
      '.',
    )
  const violations: string[] = []
  for (const [workspace, entries] of allowed) {
    for (const { dependency, evidenceFiles } of entries) {
      for (const path of evidenceFiles) {
        const evidenceOwner = owner(path)
        if (evidenceOwner !== workspace && evidenceOwner !== '.') {
          violations.push(
            `${workspace} ignores ${dependency} with evidence from ${evidenceOwner}: ${path}`,
          )
        }
      }
    }
  }
  return violations
}

export function ignoredDependencyImportPattern(dependency: string): RegExp {
  const dependencyPattern = RegExp.escape(dependency)
  return new RegExp(
    String.raw`(?:from\s+|import\s*\(\s*|require\s*\(\s*|import\s+)['"]${dependencyPattern}(?:\/[^'"]*)?['"]`,
  )
}

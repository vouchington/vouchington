import { readFileSync } from 'node:fs'
import { parse as load } from 'yaml'
import picomatch from 'picomatch'
import { describe, expect, it } from 'vitest'

import { assertNoWorkflowViolations } from '../test-helpers/workflow-fixtures.mts'
import {
  primaryPathFilters,
  runtimePathFilters,
} from '../test-helpers/path-filter-test-fixtures.mts'

type Workflow = {
  jobs?: Record<string, { uses?: string }>
}

type PathFilters = Record<string, string[]>

function loadDetectChangesFilters(): PathFilters {
  return primaryPathFilters
}

function loadRuntimeFilters(): PathFilters {
  return runtimePathFilters
}

function loadDeployPathFilters(): PathFilters {
  return load(readFileSync('.github/main-deploy-path-filters.yml', 'utf8')) as PathFilters
}

function filterMatches(globs: string[] | undefined, path: string, every = false): boolean {
  const matches = (glob: string) => picomatch.isMatch(path, glob)
  return every ? (globs ?? []).every(matches) : (globs ?? []).some(matches)
}

const pr9389Files = [
  '.agents/skills/vouchington-qa/SKILL.md',
  'ci/agent-workflow-docs.test.mts',
] as const

describe('detect-changes path filters', () => {
  it.each([
    'test-helpers/vitest.runner.shared-db-scope-guard.mts',
    'test-helpers/vitest.setup.shared-db-scope-guard.mts',
  ])('routes %s to every guarded test job', path => {
    for (const job of ['backend', 'backend-credentialed', 'web-integration']) {
      expect(filterMatches(primaryPathFilters[job], path)).toBe(true)
    }
    expect(filterMatches(runtimePathFilters['web-integration'], path, true)).toBe(true)
  })

  it.each([
    '.oxlintrc.json',
    '.oxlintrc.react.json',
    'web/.oxlintrc.json',
    'email-templates/.oxlintrc.json',
    'playwright/.oxlintrc.json',
  ])('runs tooling for an Oxlint-only change to %s', path => {
    expect(filterMatches(primaryPathFilters.tooling, path)).toBe(true)
  })

  it.each([
    ['playwright-credentialed', 'web/components/topics/settings/image-section.tsx'],
    ['playwright-credentialed', '.github/workflows/tests-playwright-credentialed.yml'],
    [
      'playwright-credentialed',
      '.github/workflows/tests-playwright-credentialed-run-playwright-credentialed-tests.sh',
    ],
    ['backend-credentialed', '.github/workflows/tests-backend-credentialed.yml'],
    [
      'backend-credentialed',
      '.github/workflows/tests-backend-credentialed-check-backend-credentialed-test-credentials.sh',
    ],
  ])('requests full %s coverage for %s', (suite, path) => {
    expect(filterMatches(primaryPathFilters[suite], path)).toBe(true)
  })

  it('routes shared CI scripts through the workflow action selector', () => {
    const shared = loadDetectChangesFilters()['workflow-action-changes']
    for (const path of [
      'ci/filter-bun-coverage.mts',
      'ci/build-infra/validate-shared-build-cache-mode.sh',
      'ci/build-infra/validate-restored-web-targets.sh',
      'ci/build-infra/build-web-targets.sh',
      'ci/ensure-static-base.sh',
      'ci/check-backend-query-profile-manifests.sh',
    ]) {
      expect(filterMatches(shared, path)).toBe(true)
    }
  })

  it('keeps shared build infrastructure scripts in every original main push route', () => {
    const scripts = [
      'validate-shared-build-cache-mode.sh',
      'validate-restored-web-targets.sh',
      'build-web-targets.sh',
    ].map(name => `ci/build-infra/${name}`)
    // main-backend.yml and main-web.yml deploy on the runtime-build-* filters instead.
    for (const area of ['docs', 'cloudflare-worker', 'lambdas', 'storybook']) {
      for (const script of scripts) {
        expect(filterMatches(loadDeployPathFilters()[area], script)).toBe(true)
      }
    }
  })

  it('builds a merge-group web image for a Playwright-only change, because Playwright gates web deploys', () => {
    const buildWeb = loadDetectChangesFilters()['build-web']
    expect(filterMatches(buildWeb, 'playwright/tests/feed.spec.ts')).toBe(true)
    expect(filterMatches(buildWeb, 'playwright/helpers/login.mts')).toBe(true)
  })

  it('runs backend catalog checks for a baseline-only change', () => {
    const backend = loadDetectChangesFilters()['backend']
    expect(filterMatches(backend, 'static-code-analysis/postgres-catalog-counts.json')).toBe(true)
    expect(filterMatches(backend, 'static-code-analysis/postgres-service-sql.json')).toBe(true)
  })

  it('routes catalog generator sources and their existing owners without all scripts', () => {
    const backend = loadDetectChangesFilters()['backend']
    for (const stem of ['generate-mcp-catalog', 'mcp-catalog-generation', 'mcp-result-fixtures']) {
      expect(filterMatches(backend, `backend/scripts/${stem}.mts`)).toBe(true)
      expect(filterMatches(backend, `backend/scripts/${stem}.test.mts`)).toBe(true)
    }
    expect(filterMatches(backend, 'backend/scripts/unrelated-operation.mts')).toBe(false)
  })

  it('routes the Storybook browser project through every Storybook trigger surface', () => {
    const projectPath = 'test-helpers/vitest-config/storybook-browser-project.mts'
    const mainStorybookPaths = loadDeployPathFilters()['storybook']

    expect(filterMatches(loadDetectChangesFilters().storybook, projectPath)).toBe(true)
    expect(filterMatches(loadRuntimeFilters().storybook, projectPath, true)).toBe(true)
    // Storybook builds its route selectors from this file.
    expect(filterMatches(mainStorybookPaths, 'localization/catalog/routes.json')).toBe(true)
    expect(filterMatches(mainStorybookPaths, projectPath)).toBe(true)
    for (const script of ['preserve-node-lcov', 'preserve-browser-lcov']) {
      expect(filterMatches(mainStorybookPaths, `.github/workflows/storybook/${script}.sh`)).toBe(
        true,
      )
    }
  })

  it('routes extracted checks scripts through their main deployment workflows', () => {
    const staticScripts = [
      '.github/workflows/checks-static-api-snapshot-git-state.sh',
      '.github/workflows/checks-static-backend-contracts.sh',
      '.github/workflows/checks-static-no-next-pages-router.sh',
    ]
    const backendSmokeScripts = [
      '.github/workflows/checks-backend-smoke-allocate-port.sh',
      '.github/workflows/checks-backend-smoke-compile-bun.sh',
      '.github/workflows/checks-backend-smoke-mcp-catalog.sh',
    ]
    const pathsByWorkflow: Record<string, string[] | undefined> = {}
    for (const area of ['cloudflare-worker', 'lambdas']) {
      pathsByWorkflow[area] = loadDeployPathFilters()[area]
    }

    for (const script of staticScripts) {
      for (const paths of Object.values(pathsByWorkflow)) {
        expect(filterMatches(paths, script)).toBe(true)
      }
    }
    for (const script of backendSmokeScripts) {
      for (const name of ['cloudflare-worker', 'lambdas']) {
        expect(filterMatches(pathsByWorkflow[name], script)).toBe(false)
      }
    }
  })

  it('routes main publication script changes to their owning workflows', () => {
    const publicationScripts = [
      ['cloudflare-worker', '.github/workflows/main-cloudflare-worker/build.sh'],
      ['lambdas', '.github/workflows/main-lambdas/build.sh'],
      ['storybook', '.github/workflows/main-storybook/build.sh'],
    ] as const

    for (const [area, scriptPath] of publicationScripts) {
      expect(filterMatches(loadDeployPathFilters()[area], scriptPath)).toBe(true)
    }
  })

  it('fails open for filter changes and routes CI control workflows through topology', () => {
    const filterPaths = ['.github/ci-path-filters.yml']
    const areaPaths = ['backend-web', 'cloudflare-worker', 'lambdas', 'tooling', 'static'].map(
      area => `.github/workflows/${area}.yml`,
    )
    const workflowPaths = [
      ...new Set(
        areaPaths.flatMap(path => {
          const workflow = load(readFileSync(path, 'utf8')) as Workflow
          return [
            path,
            ...Object.values(workflow.jobs ?? {}).flatMap(job => {
              const reusableWorkflowPath = job.uses?.replace(/^\.\//u, '')
              return reusableWorkflowPath?.startsWith('.github/workflows/ci-')
                ? [reusableWorkflowPath]
                : []
            }),
          ]
        }),
      ),
    ].toSorted()

    for (const [filters, every] of [
      [loadDetectChangesFilters(), false],
      [loadRuntimeFilters(), true],
    ] as const) {
      for (const [name, globs] of Object.entries(filters)) {
        if (name === 'workflow-action-changes') continue
        for (const path of filterPaths) {
          expect(filterMatches(globs, path, every)).toBe(true)
        }
      }
    }

    const filters = loadDetectChangesFilters()
    expect(workflowPaths.length).toBeGreaterThan(0)
    for (const path of workflowPaths) {
      expect(filterMatches(filters.tooling, path)).toBe(true)
      expect(filterMatches(filters['workflow-action-changes'], path)).toBe(true)
    }
  })

  it.each(['explain-analyze', 'postgres-schema'])(
    'selects %s when native V8 coverage inputs change',
    name => {
      const filters = loadDetectChangesFilters()
      expect(filterMatches(filters[name], 'ci/native-coverage.mts')).toBe(true)
      expect(filterMatches(filters[name], '.github/workflows/with-native-v8-coverage.sh')).toBe(
        true,
      )
    },
  )

  it('selects initialize-smoke inputs and ignores a ci-tools contract test', () => {
    const shellScripts = loadDetectChangesFilters()['shell-scripts']
    const hits = ['dev/initialize', 'dev/lib/db-target.sh', 'ci/download-with-diagnostics.sh']
    const misses = ['ci/agent-workflow-docs.test.mts', 'dev/launch-services.mts']
    assertNoWorkflowViolations(
      hits.filter(path => !filterMatches(shellScripts, path)),
      'shell-scripts misses:',
    )
    assertNoWorkflowViolations(
      misses.filter(path => filterMatches(shellScripts, path)),
      'shell-scripts unexpectedly matches:',
    )
  })

  it.each(['web/.dependency-cruiser.cjs', 'lambdas/.dependency-cruiser.cjs'])(
    'selects tooling, which tests its traversal exclusions, for %s',
    path => {
      expect(filterMatches(loadDetectChangesFilters().tooling, path)).toBe(true)
    },
  )

  it('maps the #9389 file set to tooling only', () => {
    const filters = loadDetectChangesFilters()
    for (const path of pr9389Files) {
      // Every path in this set now matches `tooling` directly: the `.agents/skills/**` glob
      // (added to close the no-mistakes affected-test planner gap in #11030) covers the skill
      // docs, and `ci/**` already covered the ci/ file.
      expect(filterMatches(filters.tooling, path)).toBe(true)
      expect(filterMatches(filters['ts-shared'], path)).toBe(false)
      expect(filterMatches(filters['explain-analyze'], path)).toBe(false)
      expect(filterMatches(filters.portability, path)).toBe(false)
      expect(filterMatches(filters['shell-scripts'], path)).toBe(false)
    }
  })
})

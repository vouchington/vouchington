import { readFileSync } from 'node:fs'
import { parse as load } from 'yaml'
import picomatch from 'picomatch'
import { describe, expect, it } from 'vitest'

import { assertNoWorkflowViolations } from '../test-helpers/workflow-fixtures.mts'
import {
  deploysOnChange,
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

  it.each([
    // Bundled or executed by the build, so a change alters the artifact.
    ['cloudflare-worker', 'cloudflare-worker/src/index.mts', true],
    ['cloudflare-worker', 'backend/config/sitemap-types.mts', true],
    ['cloudflare-worker', 'ts-shared/cache/rss-feed-params.mts', true],
    ['cloudflare-worker', 'ts-shared/user-profile-collections/catalog.mts', true],
    ['cloudflare-worker', 'pnpm-lock.yaml', true],
    ['lambdas', 'lambdas/image-resize/index.mts', true],
    ['lambdas', 'lambdas/shared/sentry.mts', true],
    ['lambdas', 'ts-shared/deploy-environment/index.mts', true],
    ['storybook', 'web/storybook/copyright-notice-detail.stories.tsx', true],
    ['storybook', 'localization/catalog/routes.json', true],
    ['docs', 'api-fixtures/v1/mcp.json', true],
    ['articles', 'articles/example.md', true],
    ['articles', 'backend/services/articles/parse.mts', true],
    // Tests, docs, CI and packages that never reach the artifact.
    ['cloudflare-worker', 'cloudflare-worker/src/bot-tier.test.mts', false],
    ['cloudflare-worker', 'cloudflare-worker/src/__tests__/index.response.test.mts', false],
    ['cloudflare-worker', 'cloudflare-worker/README.md', false],
    ['cloudflare-worker', 'backend/config/github.mts', false],
    ['cloudflare-worker', 'ts-shared/ui-messages/index.mts', false],
    ['cloudflare-worker', '.github/workflows/checks-static.yml', false],
    ['cloudflare-worker', '.github/workflows/tests-cloudflare-worker.yml', false],
    ['cloudflare-worker', 'package.json', false],
    ['lambdas', 'lambdas/image-resize/scripts/tests/smoke-test-deployment-package.mts', false],
    ['lambdas', '.github/workflows/tests-lambdas.yml', false],
    ['storybook', 'web/README.md', false],
    ['storybook', 'web/app/page.test.tsx', false],
    ['storybook', 'test-helpers/vitest-config/web-projects.mts', false],
    ['docs', 'package.json', false],
    ['articles', 'articles/README.md', false],
    ['articles', 'backend/services/articles/parse.test.mts', false],
  ])('deploys %s for %s: %s', (area, path, expected) => {
    expect(deploysOnChange(area, path)).toBe(expected)
  })

  it.each([
    'main-cloudflare-worker',
    'main-lambdas',
    'main-storybook',
    'docs-publish',
    'sync-articles',
  ])('applies the exclusions of the deploy filters in %s', file => {
    // Without `every`, a `!` pattern matches almost any file and the area always deploys.
    const source = readFileSync(`.github/workflows/${file}.yml`, 'utf8')
    expect(source).toContain(
      'predicate-quantifier: every\n          filters: .github/main-deploy-path-filters.yml',
    )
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

  it('routes the Storybook browser project through every Storybook test trigger', () => {
    const projectPath = 'test-helpers/vitest-config/storybook-browser-project.mts'

    expect(filterMatches(loadDetectChangesFilters().storybook, projectPath)).toBe(true)
    expect(filterMatches(loadRuntimeFilters().storybook, projectPath, true)).toBe(true)
  })

  it('routes main publication script changes to their owning workflows', () => {
    const publicationScripts = [
      ['cloudflare-worker', '.github/workflows/main-cloudflare-worker/build.sh'],
      ['lambdas', '.github/workflows/main-lambdas/build.sh'],
      ['storybook', '.github/workflows/main-storybook/build.sh'],
    ] as const

    for (const [area, scriptPath] of publicationScripts) {
      expect(deploysOnChange(area, scriptPath)).toBe(true)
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

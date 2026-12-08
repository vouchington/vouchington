import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(path, 'utf8')

const vitestConfig = [
  'vitest.config.mts',
  'test-helpers/vitest-config/backend-core-projects.mts',
  'test-helpers/vitest-config/backend-credentialed-projects.mts',
  'test-helpers/vitest-config/backend-data-projects.mts',
  'test-helpers/vitest-config/environment.mts',
  'test-helpers/vitest-config/storybook-browser-project.mts',
  'test-helpers/vitest-config/tooling-projects.mts',
  'test-helpers/vitest-config/web-projects.mts',
]
  .map(read)
  .join('\n')

function jobSection(workflow: string, jobName: string): string {
  const start = workflow.indexOf(`\n  ${jobName}:`)
  expect(start).toBeGreaterThanOrEqual(0)

  const rest = workflow.slice(start + 1)
  const next = rest.search(/\n {2}[a-z][a-z0-9-]*:\n/)
  return next === -1 ? rest : rest.slice(0, next)
}

function mappingSection(workflow: string, key: string): string {
  const start = workflow.indexOf(`\n  ${key}:`)
  expect(start).toBeGreaterThanOrEqual(0)

  const rest = workflow.slice(start + 1)
  const next = rest.search(/\n {2}[a-z_][a-z0-9_-]*:\n/)
  return next === -1 ? rest : rest.slice(0, next)
}

function pathFilterSection(workflow: string, filterName: string): string {
  const start = workflow.indexOf(`\n${filterName}:\n`)
  expect(start).toBeGreaterThanOrEqual(0)

  const rest = workflow.slice(start + 1)
  const next = rest.search(/\n[a-z][a-z0-9-]*:\n/)
  return next === -1 ? rest : rest.slice(0, next)
}

describe('secret-backed workflow context gates (permissions and security)', () => {
  it('runs backend image builds when runtime package helpers change', () => {
    const buildBackendFilter = pathFilterSection(
      read('.github/ci-path-filters.yml'),
      'build-backend',
    )

    expect(buildBackendFilter).toContain("'backend/**'")
  })

  it('publishes separate trusted and dependency-bot test contexts', () => {
    const workflow = read('.github/workflows/ci-detect-changes.yml')
    const classifier = read('.github/workflows/ci-detect-changes/trusted-context.sh')
    expect(workflow).toContain('run: source .github/workflows/ci-detect-changes/trusted-context.sh')

    expect(workflow).toContain(
      'trusted-secret-context: ${{ steps.trusted-context.outputs.trusted }}',
    )
    expect(workflow).toContain(
      'dependency-bot-test-context: ${{ steps.trusted-context.outputs.dependency-bot-test }}',
    )
    expect(workflow).toContain('id: trusted-context')
    expect(classifier).toContain('"dependabot[bot]"|"renovate[bot]")')
    expect(classifier).toContain('[ "$HEAD_REPO" = "$BASE_REPO" ]')
    expect(`${workflow}\n${classifier}`).not.toContain('HEAD_REF')
    expect(`${workflow}\n${classifier}`).not.toContain('dependabot/*')
    expect(`${workflow}\n${classifier}`).not.toContain('renovate/*')
  })

  it('keeps PR-controlled patch coverage uncredentialed', () => {
    const workflow = read('.github/workflows/backend.yml')
    const areaCoverageWorkflow = read('.github/workflows/ci-area-coverage.yml')
    const coverageJob = jobSection(areaCoverageWorkflow, 'coverage')

    expect(coverageJob).toContain('name: Patch Coverage')
    expect(coverageJob).not.toContain('id-token: write')
    expect(coverageJob).not.toContain('AWS_TEST_ROLE_ARN')
    expect(workflow).not.toContain(`${['coverage', 'store'].join('-')}:`)
    expect(workflow).not.toContain(`${['store', 'coverage'].join('-')}:`)

    for (const path of ['.github/workflows/main-web.yml', '.github/workflows/main-backend.yml']) {
      expect(read(path)).not.toContain(`${['store', 'coverage'].join('-')}:`)
    }
  })

  it('passes trusted_secret_context only to backend area credentialed tests', () => {
    const workflow = read('.github/workflows/backend.yml')
    const credentialedJob = jobSection(workflow, 'test-backend-credentialed')

    expect(credentialedJob).toContain('uses: ./.github/workflows/tests-backend-credentialed.yml')
    expect(credentialedJob).toContain('trusted_secret_context:')
    expect(credentialedJob).toContain('needs.changes.outputs.trusted-secret-context')
  })

  it('runs Storybook tests through the web area after static analysis', () => {
    const workflow = read('.github/workflows/web.yml')
    const runtimeFilters = read('.github/ci-path-filters.yml')
    const storybookJob = jobSection(workflow, 'storybook')
    const coverageJob = jobSection(workflow, 'coverage')
    const testsJob = jobSection(workflow, 'web')
    const storybookWorkflow = read('.github/workflows/storybook.yml')

    const storybookRuntimeFilter = pathFilterSection(runtimeFilters, 'runtime-storybook')
    expect(storybookRuntimeFilter).not.toContain('.github/workflows/')
    expect(storybookRuntimeFilter).not.toContain('.github/actions/**')
    expect(runtimeFilters).toContain('web/**')
    expect(runtimeFilters).toContain('vitest.config.mts')
    expect(runtimeFilters).toContain('package.json')
    expect(runtimeFilters).toContain('pnpm-lock.yaml')
    expect(storybookJob).toContain('needs: [changes, static-web]')
    expect(storybookJob).toContain("needs.changes.outputs.trusted-secret-context == 'true' ||")
    expect(storybookJob).toContain("needs.changes.outputs.dependency-bot-test-context == 'true'")
    expect(storybookJob).toContain('uses: ./.github/workflows/storybook.yml')
    expect(storybookJob).toContain('contents: read')
    expect(storybookJob).not.toContain('id-token: write')
    expect(storybookJob).not.toContain('deployments: write')
    expect(storybookJob).not.toContain('publish_static_artifact')
    expect(storybookJob).not.toContain('presign_manifest:')
    expect(storybookJob).toContain("publish_coverage: ${{ github.event_name == 'pull_request' }}")
    expect(storybookJob).toContain("cancel_in_progress: ${{ github.event_name == 'pull_request' }}")
    expect(storybookJob).not.toContain('publish_prefix:')
    expect(storybookJob).toContain('checkout_ref: ${{ github.sha }}')
    expect(storybookJob).not.toContain('github.event.pull_request.head.sha')
    // PR Storybook remains read-only and concurrency_key still cancels stale runs.
    expect(storybookJob).toContain(
      "concurrency_key: ${{ github.event_name == 'pull_request' && format('pr-{0}', github.event.pull_request.number) || '' }}",
    )
    expect(storybookJob).not.toContain('secrets: inherit')
    expect(coverageJob).toContain('storybook]')
    expect(testsJob).toContain('coverage,')
    expect(storybookWorkflow).toContain('workflow_call:')
    expect(storybookWorkflow).toContain('runs-on: ubuntu-latest')
    expect(storybookWorkflow).toContain(
      'VITEST_COVERAGE_SCOPE=web-storybook pnpm exec ./ci/with-node-test-options vitest run --bail=3',
    )
    expect(storybookWorkflow).toContain("VITEST_STORYBOOK_BROWSER_MAX_WORKERS: '1'")
    expect(vitestConfig).toContain('VITEST_STORYBOOK_BROWSER_MAX_WORKERS')
    expect(vitestConfig).toContain('maxWorkers: parseStorybookBrowserMaxWorkers()')
    expect(mappingSection(storybookWorkflow, 'workflow_call')).toContain('default: false')
    expect(mappingSection(storybookWorkflow, 'workflow_call')).toContain('default: main')
    expect(mappingSection(storybookWorkflow, 'workflow_call')).toContain("default: ''")
    expect(mappingSection(storybookWorkflow, 'workflow_dispatch')).toContain('default: false')
    expect(mappingSection(storybookWorkflow, 'workflow_dispatch')).toContain('default: main')
    expect(mappingSection(storybookWorkflow, 'workflow_dispatch')).toContain('cancel_in_progress:')
    expect(mappingSection(storybookWorkflow, 'workflow_dispatch')).not.toContain(
      'manual PR preview publishing',
    )
    expect(storybookWorkflow).toContain(
      "group: ${{ github.workflow }}-${{ inputs.cancel_in_progress && (inputs.concurrency_key || inputs.publish_prefix) || inputs.checkout_ref || github.sha }}-${{ inputs.cancel_in_progress && 'cancel' || 'queue' }}",
    )
    expect(storybookWorkflow).toContain('ref: ${{ inputs.checkout_ref || github.sha }}')
    expect(storybookWorkflow).toContain('cancel-in-progress: ${{ inputs.cancel_in_progress }}')
    expect(storybookWorkflow).not.toContain('inputs.trusted_secret_context')
    // PR-controlled Storybook code cannot publish or request a Pages artifact.
    // dispatch-completed-deploy.yml alone sends successful main-storybook source metadata.
    expect(storybookWorkflow).not.toContain('storybook-publish:')
    expect(storybookWorkflow).not.toContain('publish_static_artifact')
    expect(storybookWorkflow).not.toContain('CLOUDFLARE_PAGES_API_TOKEN')
    expect(storybookWorkflow).not.toContain('storybook-static')
    expect(storybookWorkflow).not.toContain('deployments: write')
    expect(storybookWorkflow).not.toContain('id-token: write')
    expect(storybookWorkflow).not.toMatch(/uses: actions\/github-script@/)
    expect(storybookWorkflow).not.toContain('\n  pull_request:')
    expect(storybookWorkflow).not.toContain('branches:\n      - main')
  })

  it('keeps completed deployment dispatch checkout-free', () => {
    for (const file of ['dispatch-completed-deploy', 'dispatch-staging-deploy']) {
      const workflow = read(`.github/workflows/${file}.yml`)
      const dispatch = jobSection(workflow, 'dispatch')
      expect(dispatch).not.toContain('actions/checkout')
      expect(dispatch).not.toContain('contents: read')
      expect(dispatch).not.toContain(`source .github/workflows/${file}/`)
      expect(dispatch).toContain(
        'gh api --method POST repos/vouchington/vouchington-infra/dispatches',
      )
    }
    const completed = read('.github/workflows/dispatch-completed-deploy.yml')
    expect(completed).toContain('SOURCE_REVISION: ${{ github.event.workflow_run.head_sha }}')
    // The four gated areas dispatch only from dispatch-staging-deploy.yml.
    for (const area of ['main-backend', 'main-web', 'main-cloudflare-worker', 'main-lambdas']) {
      expect(completed).not.toContain(`source_workflow=${area}`)
    }
    const staging = read('.github/workflows/dispatch-staging-deploy.yml')
    // The decision runs in a separate job; the job that holds the infra App secret reads only
    // validated outputs of it.
    expect(jobSection(staging, 'decide')).not.toContain('VOUCHINGTON_INFRA_APP')
  })

  it('keeps Storybook changes in their own path filter', () => {
    const runtimeFilters = read('.github/ci-path-filters.yml')
    const storybookFilter = pathFilterSection(runtimeFilters, 'runtime-storybook')
    const playwrightFilter = pathFilterSection(runtimeFilters, 'runtime-playwright')

    expect(storybookFilter).not.toContain('.github/workflows/')
    expect(storybookFilter).toContain('web/**')
    expect(playwrightFilter).toContain('playwright.config.mts')
    expect(playwrightFilter).toContain('playwright/config/**')
    expect(playwrightFilter).toContain('playwright/tests/**')
    expect(playwrightFilter).toContain('playwright/helpers/**')
    expect(playwrightFilter).toContain('playwright/global-setup.mts')
    expect(playwrightFilter).toContain('backend/scripts/seeds/playwright-seed-assertions.mts')
    expect(playwrightFilter).not.toContain(',playwright/**,')
  })
})

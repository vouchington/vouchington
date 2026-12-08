import picomatch from 'picomatch'
import { describe, expect, it } from 'vitest'

import { runtimePathFilters } from '../test-helpers/path-filter-test-fixtures.mts'
import { assertNoWorkflowViolations } from '../test-helpers/workflow-fixtures.mts'

function matchesRuntimeBuildBackend(path: string): boolean {
  const globs = runtimePathFilters['build-backend'] ?? []
  return globs.every(glob => picomatch.isMatch(path, glob, { dot: true }))
}

describe('main-backend workflow', () => {
  it('treats Dockerfile and Trivy script inputs as deployable', () => {
    const requiredInputs = [
      'api-contracts/v1/request-contracts.json',
      'api-contracts/package.json',
      'api-fixtures/package.json',
      'ci/curl-to.sh',
      'ci/package.json',
      'backend/Dockerfile',
      'backend/test-helpers/package.json',
    ]

    assertNoWorkflowViolations(
      requiredInputs.filter(input => !matchesRuntimeBuildBackend(input)),
      'runtime-build-backend missed:',
    )
  })

  it('does not deploy for backend tests, docs, unrelated actions, or stale static-check inputs', () => {
    const nonPublishingInputs = [
      'backend/services/rss-xml/anonymous-read-caches.test.mts',
      'backend/workers/background-cpu/__tests__/handlers.dispatch.real-glide.mock.test.mts',
      'backend/test-helpers/entities/users.mts',
      'backend/services/example/test-helpers/fixture.mts',
      'backend/scripts/tests/example.mts',
      'backend/AGENTS.md',
      '.github/actions/build-web-images/action.yml',
      '.github/actions/build-web-targets/action.yml',
      '.github/workflows/tests-backend-unit.yml',
      '.github/workflows/checks-static.yml',
      '.github/workflows/checks-static-backend-contracts.sh',
      '.github/workflows/checks-backend-smoke.yml',
      'ci/check-backend-query-profile-manifests.sh',
      'ci/check-live-mcp-catalog.mjs',
      'ci/mcp-tool-file-registration.mts',
      'ci/check-scheduled-job-schedules.mts',
      'ci/check-seed-topic-csvs.mts',
      'ci/generated-ddl-inserts/generated-ddl-insert-invariants.mts',
      'ci/build-infra/build-web-targets.sh',
      'seed/ai-topics.csv',
      'api-fixtures/v1/manifest.json',
      'vitest.config.mts',
    ]

    assertNoWorkflowViolations(
      nonPublishingInputs.filter(input => matchesRuntimeBuildBackend(input)),
      'runtime-build-backend unexpectedly matched:',
    )
  })

  it('still deploys when a commit mixes excluded backend tests with runtime backend source', () => {
    const mixed = [
      'backend/services/rss-xml/anonymous-read-caches.test.mts',
      'backend/services/rss-xml/anonymous-read-caches.mts',
    ]

    expect(mixed.some(file => matchesRuntimeBuildBackend(file))).toBe(true)
  })
})

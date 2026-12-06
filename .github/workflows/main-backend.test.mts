import { readFileSync } from 'node:fs'

import picomatch from 'picomatch'
import { parse as load } from 'yaml'
import { describe, expect, it } from 'vitest'

import {
  matchesWorkflowPaths,
  primaryPathFilters,
  runtimePathFilters,
} from '../test-helpers/path-filter-test-fixtures.mts'
import { assertNoWorkflowViolations } from '../test-helpers/workflow-fixtures.mts'

type MainBackendWorkflow = {
  on?: { push?: { paths?: string[] } }
}

function mainBackendPushPaths(): string[] {
  const workflow = load(
    readFileSync('.github/workflows/main-backend.yml', 'utf8'),
  ) as MainBackendWorkflow
  return workflow.on?.push?.paths ?? []
}

function matchesRuntimeBuildBackend(path: string): boolean {
  const globs = runtimePathFilters['build-backend'] ?? []
  return globs.every(glob => picomatch.isMatch(path, glob, { dot: true }))
}

function expandTopLevelBrace(glob: string): string[] {
  if (!glob.startsWith('{') || !glob.endsWith('}')) return [glob]
  return glob.slice(1, -1).split(',')
}

describe('main-backend workflow', () => {
  it('keeps on.push.paths aligned with runtime-build-backend plus the workflow file itself', () => {
    const pushPaths = mainBackendPushPaths()
    const pushPositives = pushPaths.filter(glob => !glob.startsWith('!'))
    const pushNegatives = pushPaths.filter(glob => glob.startsWith('!'))

    const runtimeGlobs = runtimePathFilters['build-backend'] ?? []
    const runtimePositives = runtimeGlobs
      .filter(glob => !glob.startsWith('!'))
      .flatMap(expandTopLevelBrace)
      .filter(glob => glob !== 'backend/Dockerfile')
    const runtimeNegatives = runtimeGlobs.filter(glob => glob.startsWith('!'))

    expect(pushPositives).toContain('.github/workflows/main-backend.yml')
    expect(
      new Set(pushPositives.filter(glob => glob !== '.github/workflows/main-backend.yml')),
    ).toEqual(new Set(runtimePositives))
    expect(pushNegatives).toEqual(runtimeNegatives)
  })

  it('triggers both main publication and runtime-build-backend for Dockerfile and Trivy script inputs', () => {
    const pushPaths = mainBackendPushPaths()
    const requiredInputs = [
      'api-contracts/v1/request-contracts.json',
      'api-contracts/package.json',
      'api-fixtures/package.json',
      'ci/curl-to.sh',
      'ci/package.json',
      'backend/Dockerfile',
      'backend/test-helpers/package.json',
    ]

    expect(primaryPathFilters.backend).toContain('ci/package.json')
    assertNoWorkflowViolations(
      requiredInputs.filter(input => !matchesWorkflowPaths(pushPaths, input)),
      'main-backend.yml push.paths missed:',
    )
    assertNoWorkflowViolations(
      requiredInputs.filter(input => !matchesRuntimeBuildBackend(input)),
      'runtime-build-backend missed:',
    )
  })

  it('does not trigger on backend tests, docs, unrelated actions, or stale static-check inputs', () => {
    const pushPaths = mainBackendPushPaths()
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
      nonPublishingInputs.filter(input => matchesWorkflowPaths(pushPaths, input)),
      'main-backend.yml push.paths unexpectedly matched:',
    )
    assertNoWorkflowViolations(
      nonPublishingInputs.filter(input => matchesRuntimeBuildBackend(input)),
      'runtime-build-backend unexpectedly matched:',
    )
  })

  it('still triggers when a commit mixes excluded backend tests with runtime backend source', () => {
    const pushPaths = mainBackendPushPaths()
    const mixed = [
      'backend/services/rss-xml/anonymous-read-caches.test.mts',
      'backend/services/rss-xml/anonymous-read-caches.mts',
    ]

    expect(mixed.some(file => matchesWorkflowPaths(pushPaths, file))).toBe(true)
    expect(mixed.some(file => matchesRuntimeBuildBackend(file))).toBe(true)
  })
})

import { describe, expect, it } from 'vitest'
import { createArtifactPatternMatcher } from './cleanup-artifacts-pattern-matcher.mts'
import { classifyArtifact, isExplicitlyClassified } from './cleanup-artifacts-patterns.mts'

const KEEP_NAMES = [
  'image-resize-lambda-123456789-2',
  'cloudflare-worker-123456789-2',
  'articles-123456789-2',
  'storybook-123456789-2',
  'next-static-abc123',
  // Best-effort diagnostic evidence for an intermittent CI failure (issue #10937).
  // retention-days: 7 already bounds storage cost, so there is no need to also delete it on the
  // very run whose evidence it is meant to preserve.
  'web-build-timings-build-web-targets-123-1',
  // Same reasoning as web-build-timings-* above, for issue #51: a flaky test that fails then
  // passes on retry is exactly the case these diagnostics exist to capture.
  'playwright-test-results-shard-2',
  // Per-shard backend JUnit reports are per-file duration evidence for shard-size audits; keep
  // them for their seven-day retention instead of sweeping them after a successful run.
  'backend-junit-shard-2',
  'backend-modules-junit',
  'lambdas-junit',
  'postgres-schema-junit',
  'tooling-junit',
  'ts-shared-junit',
  'storybook-browser-junit',
  'web-api-junit-shard-2',
  'web-integration-junit-shard-2',
  'web-test-report-shard-1',
  'playwright-junit-shard-2',
  'playwright-credentialed-junit',
  'playwright-server-logs-shard-2',
  'wrangler-logs-2',
]

const DELETE_NAMES = [
  'cache-plan-1',
  'backend-query-profile-hits-shard-2',
  'code-review-payload-abc123',
  'lcov-full-web-shard-1',
  'playwright-otel-output-shard-2',
  'browser-debug-log-storybook-1',
  'web-integration-artifacts',
  'web-integration-shard-2-artifacts',
  'web-test-report-debug',
  'backend-postgres-123456789',
  'explain-analyze-results',
  'explain-analyze-results-partition',
  'gitleaks-report',
  'trivy-backend-abc123',
  'codex-debug',
  'codex-transcript',
  'release-1.2.3',
]

describe('classifyArtifact', () => {
  it.each(KEEP_NAMES)('keeps %s', name => {
    expect(classifyArtifact(name)).toBe('keep')
  })

  it.each(DELETE_NAMES)('deletes %s', name => {
    expect(classifyArtifact(name)).toBe('delete')
  })

  it('retains an unrecognized name', () => {
    expect(classifyArtifact('some-brand-new-artifact')).toBe('keep')
  })
})

describe('isExplicitlyClassified', () => {
  it('keeps and explicitly classifies sharded web JUnit reports', () => {
    expect(isExplicitlyClassified('web-test-report-shard-12')).toBe(true)
    expect(classifyArtifact('web-test-report-shard-12')).toBe('keep')
    expect(isExplicitlyClassified('web-test-report')).toBe(false)
  })

  it.each([...KEEP_NAMES, ...DELETE_NAMES])('classifies %s explicitly', name => {
    expect(isExplicitlyClassified(name)).toBe(true)
  })

  it('flags an unrecognized name as not explicitly classified', () => {
    expect(isExplicitlyClassified('some-brand-new-artifact')).toBe(false)
  })
})

describe('artifact pattern grammar', () => {
  it('supports exact names and one trailing wildcard only', () => {
    const matches = createArtifactPatternMatcher(['exact-name', 'prefix-*'])

    expect(matches('exact-name')).toBe(true)
    expect(matches('prefix-shard-1')).toBe(true)
    expect(matches('prefix')).toBe(false)
  })

  it.each(['*', '*-suffix', 'prefix-?', 'prefix-[12]', 'prefix-{one,two}', 'prefix-**'])(
    '%s is rejected',
    pattern => {
      expect(() => createArtifactPatternMatcher([pattern])).toThrow('unsupported artifact pattern')
    },
  )
})

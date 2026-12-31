import { describe, expect, it } from 'vitest'

import { cachePathsAreAllowed } from './workflow-cache-pnpm-parsing.mts'
import { workflowCachePnpmViolations } from './workflow-cache-pnpm-policy.mts'

import {
  action,
  base,
  changed,
  setup,
  workflow,
} from './test-helpers/workflow-cache-pnpm-fixtures.mts'

describe('workflow cache and pnpm policies', () => {
  it('accepts a complete finite workflow fixture', () => {
    expect(workflowCachePnpmViolations(base)).toEqual([])
  })

  it('requires a setup-node call site in a workflow', () => {
    const expected = 'Expected at least one actions/setup-node workflow call site'
    expect(workflowCachePnpmViolations(base)).not.toContain(expected)

    const source = base
      .get(`${workflow}test.yml`)!
      .replace(`- uses: actions/setup-node@${'a'.repeat(40)} # v6`, '- name: No setup-node')
    const withoutWorkflowSetup = changed(`${workflow}test.yml`, source)
    withoutWorkflowSetup.set(
      `${action}build-web-targets/action.yml`,
      `${base.get(`${action}build-web-targets/action.yml`)}    - uses: actions/setup-node@${'a'.repeat(40)} # v6\n`,
    )
    expect(workflowCachePnpmViolations(withoutWorkflowSetup)).toContain(expected)
  })

  it.each([
    ['Playwright browsers', '~/.cache/ms-playwright', true],
    [
      'shared web paths in unrelated action',
      ['web/.next/standalone', 'web/.next/static', 'cloudflare-worker/dist'],
      false,
    ],
    ['node_modules', 'node_modules', false],
    ['npm store', '~/.npm', false],
    ['yarn store', '~/.cache/yarn', false],
    ['arbitrary cache', '.cache/vite/vitest', false],
    ['mixed paths', ['~/.cache/ms-playwright', 'node_modules'], false],
    ['missing path', undefined, false],
  ])('%s allowed: %s', (_name, value, allowed) => {
    expect(cachePathsAreAllowed(value)).toBe(allowed)
  })

  it('rejects web runtime cache paths even in build-web-targets', () => {
    const paths = ['web/.next/standalone', 'web/.next/static', 'cloudflare-worker/dist']
    expect(cachePathsAreAllowed(paths, `${action}build-web-targets/action.yml`)).toBe(false)
    expect(
      cachePathsAreAllowed([...paths, 'web/.next/cache'], `${action}build-web-targets/action.yml`),
    ).toBe(false)
  })

  it('allows only the planner install directory in main-tests', () => {
    const planner = '${{ runner.temp }}/no-mistakes-${{ steps.planner.outputs.version }}'
    const mainTests = '.github/workflows/main-tests.yml'
    expect(cachePathsAreAllowed(planner, mainTests)).toBe(true)
    expect(cachePathsAreAllowed(planner, '.github/workflows/other.yml')).toBe(false)
    expect(cachePathsAreAllowed([planner, 'node_modules'], mainTests)).toBe(false)
    expect(
      cachePathsAreAllowed('backend-unit-timings', '.github/workflows/tests-backend-unit.yml'),
    ).toBe(false)
  })

  it('allows only the lingua-rs binary path in setup-backend', () => {
    const path =
      'node_modules/.pnpm/lingua-rs@${{ steps.lingua-rs.outputs.version }}/node_modules/lingua-rs/lingua_rs.*.node'
    const setupBackend = `${action}setup-backend/action.yml`
    expect(cachePathsAreAllowed(path, setupBackend)).toBe(true)
    expect(cachePathsAreAllowed([path, 'node_modules'], setupBackend)).toBe(false)
    expect(cachePathsAreAllowed(path, `${action}other/action.yml`)).toBe(false)
  })

  it.each(['setup-backend', 'restore-aws-emulator'])(
    'allows the AWS Emulator directory in %s',
    name => {
      const source = `${action}${name}/action.yml`
      expect(cachePathsAreAllowed('.cache/aws-emulator', source)).toBe(true)
      expect(cachePathsAreAllowed(['.cache/aws-emulator', 'node_modules'], source)).toBe(false)
      expect(cachePathsAreAllowed('.cache/aws-emulator', `${action}other/action.yml`)).toBe(false)
    },
  )

  it('limits the fake-gcs-server cache to its versioned directory and action', () => {
    const source = `${action}cache-fake-gcs-server/action.yml`
    const path = '.cache/fake-gcs-server/${{ steps.fake-gcs-server.outputs.version }}'
    expect(cachePathsAreAllowed(path, source)).toBe(true)
    expect(cachePathsAreAllowed('.cache/fake-gcs-server', source)).toBe(false)
    expect(cachePathsAreAllowed(path, `${action}other/action.yml`)).toBe(false)
  })

  it('allows only the stopped seed archive in the EXPLAIN workflow', () => {
    const directory = '${{ runner.temp }}/explain-seeded'
    const archive = `${directory}/explain-seeded-pgdata.tar.zst`
    expect(cachePathsAreAllowed(archive, `${workflow}explain-analyze.yml`)).toBe(true)
    expect(cachePathsAreAllowed(directory, `${workflow}explain-analyze.yml`)).toBe(false)
    expect(cachePathsAreAllowed(archive, `${workflow}test.yml`)).toBe(false)
  })

  it('rejects an unapproved flow-style cache step', () => {
    const source =
      'jobs: { test: { steps: [{ uses: actions/cache@sha, with: { path: node_modules } }] } }'
    expect(workflowCachePnpmViolations(changed(`${workflow}test.yml`, source))).toContain(
      '.github/workflows/test.yml: actions/cache step 1 has unapproved path "node_modules".',
    )
  })

  it('checks Playwright cache ordering through nested local composites', () => {
    const job = `${base.get(`${workflow}test.yml`)}\n  nested:\n    steps:\n      - uses: ./.github/actions/outer\n`
    const outer = 'runs:\n  using: composite\n  steps:\n    - uses: ./.github/actions/inner\n'
    const inner = `runs:
  using: composite
  steps:
    - id: inputs
      run: version=$(node -p "require('playwright-core/package.json').version") && echo "version=$version"
    - uses: actions/cache/restore@sha
      with:
        path: ~/.cache/ms-playwright
        key: playwright-browsers-\${{ runner.os }}-\${{ runner.arch }}-\${{ steps.inputs.outputs.version }}-chromium
    - name: Nested install
      run: pnpm exec playwright install chromium
`
    const passing = new Map([
      ...changed(`${workflow}test.yml`, job),
      [`${action}outer/action.yml`, outer],
      [`${action}inner/action.yml`, inner],
    ])
    expect(workflowCachePnpmViolations(passing)).toEqual([])
    const broken = new Map(passing)
    broken.set(
      `${action}inner/action.yml`,
      inner.replace('path: ~/.cache/ms-playwright', 'path: node_modules'),
    )
    expect(workflowCachePnpmViolations(broken)).toContain(
      'test.yml#nested: step "Nested install" installs Playwright browsers without a preceding actions/cache step for ~/.cache/ms-playwright.',
    )
  })

  it.each([
    [
      'package cache',
      'package-manager-cache: false',
      'cache: pnpm',
      '.github/workflows/test.yml: package manager cache is prohibited',
    ],
    [
      'Playwright cache key',
      'steps.inputs.outputs.version',
      'steps.inputs.outputs.lockfile-hash',
      '.github/workflows/test.yml: "- uses: actions/cache@sha" must use the shared Playwright browser key.',
    ],
    [
      'Playwright install',
      'path: ~/.cache/ms-playwright',
      'path: node_modules',
      'test.yml#browser: step "Install browsers" installs Playwright browsers without a preceding actions/cache step for ~/.cache/ms-playwright.',
    ],
    [
      'Docker metadata',
      'BUILDX_METADATA_PROVENANCE: disabled',
      'BUILDX_METADATA_PROVENANCE: enabled',
      '.github/workflows/test.yml#browser: Docker build metadata provenance must be disabled',
    ],
    [
      'setup-node version',
      `actions/setup-node@${'a'.repeat(40)} # v6`,
      `actions/setup-node@${'b'.repeat(40)} # v5`,
      '.github/workflows/test.yml: setup-node must be v6 or higher',
    ],
  ])('rejects broken %s policy', (_name, original, replacement, expected) => {
    const source = base.get(`${workflow}test.yml`)!.replace(original, replacement)
    expect(workflowCachePnpmViolations(changed(`${workflow}test.yml`, source))).toContain(expected)
  })

  it('rejects a direct pnpm install in an unapproved workflow', () => {
    const source = `${base.get(`${workflow}test.yml`)}\n      - run: pnpm install\n`
    expect(workflowCachePnpmViolations(changed(`${workflow}test.yml`, source))).toContain(
      'pnpm install must be owned by setup-node-pnpm; direct sites: .github/workflows/test.yml#browser',
    )
  })

  it('rejects a setup call after credentials', () => {
    const source = `jobs:\n  browser:\n    steps:\n      - uses: aws-actions/configure-aws-credentials@sha\n      - uses: ${setup}\n`
    expect(workflowCachePnpmViolations(changed(`${workflow}test.yml`, source))).toContain(
      '.github/workflows/test.yml#browser: setup after credentials',
    )
  })

  it('rejects an invalid install-scripts opt-out', () => {
    const source = base
      .get(`${workflow}plan-completion.yml`)!
      .replace("install-scripts: 'false'", "install-scripts: 'no'")
    expect(
      workflowCachePnpmViolations(changed(`${workflow}plan-completion.yml`, source)),
    ).toContain('.github/workflows/plan-completion.yml#audit: install-scripts must be false')
  })

  it.each([
    [
      'lockfile hash computation',
      `node -p "require('playwright-core/package.json').version"`,
      'sha256sum pnpm-lock.yaml',
      '.github/workflows/test.yml: "- uses: actions/cache@sha" must derive the version from playwright-core.',
    ],
    [
      'OS and architecture cache scope',
      'runner.arch',
      'github.ref',
      '.github/workflows/test.yml: "- uses: actions/cache@sha" must use the shared Playwright browser key.',
    ],
    [
      'restore keys',
      'path: ~/.cache/ms-playwright',
      'path: ~/.cache/ms-playwright\n          restore-keys: stale-',
      '.github/workflows/test.yml: Playwright cache "- uses: actions/cache@sha" must not declare restore-keys.',
    ],
    [
      'unexpected setup input',
      `- uses: ${setup}`,
      `- uses: ${setup}\n        with:\n          cache: pnpm`,
      '.github/workflows/test.yml#browser: unexpected setup input cache',
    ],
    [
      'unbounded deadline',
      `- uses: ${setup}`,
      `- uses: ${setup}\n        with:\n          deadline-seconds: 120`,
      '.github/workflows/test.yml#browser: deadline is not below the step cap',
    ],
    [
      'short cap without deadline',
      `- uses: ${setup}`,
      `- uses: ${setup}\n        timeout-minutes: 5`,
      '.github/workflows/test.yml#browser: deadline is not below the step cap',
    ],
  ])('rejects broken %s policy', (_name, original, replacement, expected) => {
    const source = base.get(`${workflow}test.yml`)!.replace(original, replacement)
    expect(workflowCachePnpmViolations(changed(`${workflow}test.yml`, source))).toContain(expected)
  })

  it('rejects job-level credentials on dependency setup', () => {
    const source = base
      .get(`${workflow}test.yml`)!
      .replace(
        '  browser:\n    steps:',
        '  browser:\n    env:\n      TOKEN: ${{ secrets.TOKEN }}\n    steps:',
      )
    expect(workflowCachePnpmViolations(changed(`${workflow}test.yml`, source))).toContain(
      '.github/workflows/test.yml#browser: job-level secret environment',
    )
  })

  it('rejects changed script-free install callers', () => {
    const source = base
      .get(`${workflow}plan-completion.yml`)!
      .replace("install-scripts: 'false'", "install-scripts: 'true'")
    expect(
      workflowCachePnpmViolations(changed(`${workflow}plan-completion.yml`, source)),
    ).toContain(
      `Script-free install callers differ: ${[
        'ci-area-coverage.yml#coverage',
        'docs-publish.yml#detect-changes',
        'main-cloudflare-worker.yml#detect-changes',
        'main-lambdas.yml#detect-changes',
        'main-storybook.yml#detect-changes',
      ]
        .map(caller => workflow + caller)
        .join(', ')}`,
    )
  })

  it('rejects Docker build record uploads', () => {
    const path = `${action}build-web-images/action.yml`
    const source = base
      .get(path)!
      .replace("DOCKER_BUILD_RECORD_UPLOAD: 'false'", "DOCKER_BUILD_RECORD_UPLOAD: 'true'")
    expect(workflowCachePnpmViolations(changed(path, source))).toContain(
      'build-web-images must disable Docker build record and summary',
    )
  })

  it('rejects a missing EXPLAIN result upload', () => {
    const path = `${workflow}explain-analyze.yml`
    const source = base.get(path)!.replace('if: always()', 'if: success()')
    expect(workflowCachePnpmViolations(changed(path, source))).toContain(
      'explain-analyze must upload results always',
    )
  })
})

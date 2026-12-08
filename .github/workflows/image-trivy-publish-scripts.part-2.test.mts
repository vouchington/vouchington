import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

const publishScript = resolve('.github/actions/build-backend-images/publish-images.sh')
const digest = `sha256:${'a'.repeat(64)}`
const fixtures: string[] = []

function createFixture() {
  const root = mkdtempSync(join(tmpdir(), 'backend-publish-logs-'))
  fixtures.push(root)
  const bin = join(root, 'bin')
  mkdirSync(bin)
  const files = {
    log: join(root, 'commands.log'),
    summary: join(root, 'summary'),
    output: join(root, 'output'),
  }
  for (const file of [files.log, files.summary, files.output]) writeFileSync(file, '')
  executable(bin, 'sleep', 'exit 0')
  executable(bin, 'timeout', 'shift\nexec "$@"')
  executable(bin, 'jq', "printf 'worker-io\\n'")
  return { root, bin, ...files }
}

function executable(bin: string, name: string, body: string): void {
  writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 })
}

function runPublish(fixture: ReturnType<typeof createFixture>) {
  return spawnSync('/bin/bash', ['--noprofile', '--norc', '-e', '-o', 'pipefail', publishScript], {
    cwd: fixture.root,
    encoding: 'utf8',
    env: {
      ...process.env,
      IMAGE_REPOSITORY: 'local/fixture',
      IMAGE_TAG: 'sha-1',
      GHCR_NAMESPACE: 'ghcr.io/owner',
      REGISTRY_PASSWORD: 'token',
      REGISTRY_USERNAME: 'actor',
      ACTIVE_WORKER_IMAGES: 'worker-cpu worker-io',
      MISSING_TARGETS: '["worker-io"]',
      GITHUB_EVENT_NAME: 'workflow_run',
      GITHUB_STEP_SUMMARY: fixture.summary,
      GITHUB_OUTPUT: fixture.output,
      PUSH_LOG: fixture.log,
      PATH: `${fixture.bin}${delimiter}${process.env.PATH ?? ''}`,
    },
  })
}

describe('backend publish-images.sh log quality and failure diagnostics', () => {
  afterEach(() => {
    for (const root of fixtures.splice(0)) rmSync(root, { recursive: true, force: true })
  })

  it('omits per-layer progress on a healthy push while keeping the published digest', () => {
    const fixture = createFixture()
    executable(
      fixture.bin,
      'docker',
      [
        'if [ "$1" = push ]; then',
        '  echo "The push refers to repository [ghcr.io/owner/worker-io]"',
        '  echo "a66f9bd90be7: Preparing"',
        '  echo "69738765b42b: Waiting"',
        '  echo "30884b21b6a1: Layer already exists"',
        `  echo "sha-1: digest: ${digest} size: 1"`,
        'fi',
      ].join('\n'),
    )
    const result = runPublish(fixture)

    expect(result.status).toBe(0)
    expect(result.stdout).toContain(`✓ published ghcr.io/owner/worker-io:sha-1 (${digest})`)
    expect(result.stdout).not.toContain('Preparing')
    expect(result.stdout).not.toContain('Waiting')
    expect(result.stdout).not.toContain('Layer already exists')
    expect(readFileSync(fixture.output, 'utf8')).toBe(`worker_io_digest=${digest}\n`)
    expect(readFileSync(fixture.summary, 'utf8')).toContain(
      `- \`ghcr.io/owner/worker-io:sha-1\` — \`${digest}\``,
    )
  })

  it('prints captured progress and timeout status when a push times out', () => {
    const fixture = createFixture()
    executable(
      fixture.bin,
      'docker',
      [
        'if [ "$1" = push ]; then',
        '  echo "a66f9bd90be7: Preparing"',
        '  echo "69738765b42b: Waiting"',
        '  exit 124',
        'fi',
      ].join('\n'),
    )
    const result = runPublish(fixture)

    expect(result.status).toBe(124)
    expect(result.stdout).toContain('a66f9bd90be7: Preparing')
    expect(result.stdout).toContain('69738765b42b: Waiting')
    expect(result.stdout).toContain(
      '::warning::docker push attempt 1 of ghcr.io/owner/worker-io:sha-1 timed out after 75s (exit 124); retrying.',
    )
    expect(result.stdout).toContain(
      '::error::docker push of ghcr.io/owner/worker-io:sha-1 timed out after 75s (exit 124) after 3 attempts.',
    )
    expect(readFileSync(fixture.output, 'utf8')).toBe('')
  })

  it('prints failed attempt output on retry but omits layer progress after the retry succeeds', () => {
    const fixture = createFixture()
    executable(
      fixture.bin,
      'docker',
      [
        'if [ "$1" = push ]; then',
        '  n=$(cat "$PUSH_LOG.pushes" 2>/dev/null || echo 0); echo $((n + 1)) > "$PUSH_LOG.pushes"',
        '  if [ "$n" -eq 0 ]; then',
        '    echo "a66f9bd90be7: Retrying in 5 seconds"',
        '    exit 1',
        '  fi',
        '  echo "30884b21b6a1: Layer already exists"',
        `  echo "sha-1: digest: ${digest} size: 1"`,
        'fi',
      ].join('\n'),
    )
    const result = runPublish(fixture)

    expect(result.status).toBe(0)
    expect(result.stdout).toContain('a66f9bd90be7: Retrying in 5 seconds')
    expect(result.stdout).toContain(
      '::warning::docker push attempt 1 of ghcr.io/owner/worker-io:sha-1 failed (exit 1); retrying.',
    )
    expect(result.stdout).not.toContain('Layer already exists')
    expect(result.stdout).toContain(`✓ published ghcr.io/owner/worker-io:sha-1 (${digest})`)
    expect(readFileSync(fixture.output, 'utf8')).toBe(`worker_io_digest=${digest}\n`)
  })

  it('prints raw push output when an exit-0 push carries no digest', () => {
    const fixture = createFixture()
    executable(
      fixture.bin,
      'docker',
      'if [ "$1" = push ]; then echo "unexpected push output without digest"; fi',
    )
    const result = runPublish(fixture)

    expect(result.status).toBe(1)
    expect(result.stdout).toContain('unexpected push output without digest')
    expect(result.stdout).toContain(
      '::error::ghcr.io/owner/worker-io:sha-1 was pushed but no digest could be read back.',
    )
  })
})

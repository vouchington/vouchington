import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'
import { parse } from 'yaml'

const fixtures: string[] = []
const actionDirectory = '.github/actions/build-web-images'
const action = parse(readFileSync(`${actionDirectory}/action.yml`, 'utf8')) as {
  runs: { steps: Array<{ env?: Record<string, string> }> }
}
const trivyVersion = action.runs.steps.find(step => step.env?.TRIVY_VERSION)?.env?.TRIVY_VERSION
if (!trivyVersion) throw new Error('Web image action must declare its scanner version')

function createFixture() {
  const root = mkdtempSync(join(tmpdir(), 'build-web-image-action-'))
  fixtures.push(root)
  const bin = join(root, 'bin')
  mkdirSync(bin)
  return { root, bin }
}

function executable(bin: string, name: string, body: string): void {
  writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 })
}

function run(script: string, root: string, bin: string, env: Record<string, string> = {}) {
  return spawnSync('/bin/bash', [resolve(actionDirectory, script)], {
    encoding: 'utf8',
    env: { ...process.env, ...env, PATH: `${bin}${delimiter}${process.env.PATH ?? ''}` },
    cwd: root,
  })
}

describe('web image composite action shell programs', () => {
  afterEach(() => {
    for (const root of fixtures.splice(0)) rmSync(root, { recursive: true, force: true })
  })

  it('reports the inspected image size in the job summary', () => {
    const { root, bin } = createFixture()
    const summary = join(root, 'summary')
    executable(bin, 'docker', 'printf "1048576\\n"')
    executable(bin, 'numfmt', 'printf "1.0MiB\\n"')

    const result = run('report-image-size.sh', root, bin, {
      IMAGE_REPOSITORY: 'local/fixture',
      IMAGE_TAG: 'sha',
      GITHUB_STEP_SUMMARY: summary,
    })

    expect(result.status).toBe(0)
    expect(result.stdout).toBe('Web image size: 1.0MiB (1048576 bytes)\n')
    expect(readFileSync(summary, 'utf8')).toBe(
      '## Docker Image Size\n\n- Image: `local/fixture/web:sha`\n- Size: `1.0MiB` (1048576 bytes)\n',
    )
  })

  it('accepts an installed Trivy version without fetching an archive', () => {
    const { root, bin } = createFixture()
    executable(bin, 'trivy', 'printf "Version: %s\\n" "$TRIVY_VERSION"')
    executable(bin, 'uname', 'exit 9')

    const result = run('install-trivy.sh', root, bin, { TRIVY_VERSION: trivyVersion })

    expect(result.status).toBe(0)
    expect(result.stdout).toBe(`trivy ${trivyVersion} already installed\n`)
  })

  it('reports an unsupported Trivy install platform before any download', () => {
    const { root, bin } = createFixture()
    executable(bin, 'trivy', 'exit 1')
    executable(bin, 'uname', 'printf "OtherOS\\n"')

    const result = run('install-trivy.sh', root, bin, { TRIVY_VERSION: trivyVersion })

    expect(result.status).toBe(1)
    expect(result.stderr).toBe('Unsupported platform: OtherOS-OtherOS\n')
  })

  it('downloads the Trivy archive once more on a checksum mismatch, then names every digest', () => {
    const { root, bin } = createFixture()
    executable(bin, 'trivy', 'exit 1')
    executable(bin, 'uname', 'case "$1" in -s) echo Linux;; *) echo x86_64;; esac')
    executable(
      bin,
      'curl',
      `echo call >> "${root}/curl.log"
out=''; url=''
while [ $# -gt 0 ]; do
  case "$1" in --output) out="$2"; shift 2;; http*) url="$1"; shift;; *) shift;; esac
done
case "$url" in
  *checksums.txt) echo "${'d'.repeat(64)}  trivy_${trivyVersion}_Linux-64bit.tar.gz" > "$out";;
  *) echo "corrupt" > "$out";;
esac
printf 200`,
    )

    const result = run('install-trivy.sh', root, bin, {
      TRIVY_VERSION: trivyVersion,
      CI_DOWNLOAD_BACKOFF_SECONDS: '0',
      GITHUB_WORKSPACE: resolve('.'),
      RUNNER_TEMP: root,
      HOME: root,
    })

    expect(result.status).toBe(1)
    expect(readFileSync(join(root, 'curl.log'), 'utf8').split('\n').filter(Boolean)).toHaveLength(3)
    expect(result.stderr).toMatch(
      /checksum mismatch on 2 attempts: expected d{64}, got [0-9a-f]{64} [0-9a-f]{64}/,
    )
  })

  it('fails the Trivy guard and records the missing scanner', () => {
    const { root, bin } = createFixture()
    const summary = join(root, 'summary')
    const result = spawnSync('/bin/bash', [resolve(actionDirectory, 'trivy-install-guard.sh')], {
      cwd: root,
      encoding: 'utf8',
      env: { PATH: `${bin}:/usr/bin:/bin`, GITHUB_STEP_SUMMARY: summary },
    })

    expect(result.status).toBe(1)
    expect(readFileSync(summary, 'utf8')).toBe(
      '✗ Trivy was not installed — container scans cannot run.\n',
    )
  })

  it.each([
    {
      html: '<html><main>ready</main></html>',
      status: 0,
      message: 'test attributes are successfully stripped',
      loopbackChecked: true,
    },
    {
      html: '<html><main data-testid="leak">ready</main></html>',
      status: 1,
      message: 'unstripped test attributes',
      loopbackChecked: true,
    },
    {
      html: '<html><main>ready</main></html>',
      health: '',
      status: 1,
      message: '/healthz returned 200 without the expected content',
      loopbackChecked: false,
    },
    {
      html: '<html><main>ready</main></html>',
      robotsStatus: '500',
      status: 1,
      message: '/robots.txt returned HTTP 500',
      loopbackChecked: false,
    },
    {
      html: '<html><main>ready</main></html>',
      config:
        '<html><script>window.dispatchEvent(new Event("voucha:runtime-public-config-ready"))</script></html>',
      configType: 'text/html; charset=utf-8',
      status: 1,
      message: '/runtime-sentry-config.js returned HTTP 200 without application/javascript',
      loopbackChecked: false,
    },
    {
      html: '<html><main>ready</main></html>',
      config: '',
      status: 1,
      message: '/runtime-sentry-config.js returned 200 without the expected content',
      loopbackChecked: false,
    },
    {
      html: '',
      status: 1,
      message: '/ returned 200 without the expected content',
      loopbackChecked: false,
    },
  ])(
    'checks the smoke response and cleans up the container: $message',
    ({ html, health, robotsStatus, config, configType, status, message, loopbackChecked }) => {
      const { root, bin } = createFixture()
      const dockerLog = join(root, 'docker.log')
      executable(bin, 'python3', 'printf "4171 4172\\n"')
      executable(
        bin,
        'node',
        'if [[ "$1" == *localization-smoke-backend.mts ]]; then exec /usr/bin/tail -f /dev/null; fi',
      )
      executable(
        bin,
        'docker',
        'printf "%s\\n" "$*" >> "$DOCKER_LOG"\nif [[ "$1" == run ]]; then printf "fixture-container\\n"; fi',
      )
      executable(
        bin,
        'curl',
        `if [[ " $* " == *" -w "* ]]; then
  status=200
  type='text/html'
  case "$*" in
    */healthz) body=$SMOKE_HEALTH ;;
    */robots.txt) body='User-Agent: *'; status=$SMOKE_ROBOTS_STATUS ;;
    */runtime-sentry-config.js) body=$SMOKE_CONFIG; type=$SMOKE_CONFIG_TYPE ;;
    *) body=$SMOKE_HTML ;;
  esac
  while [[ "$1" != "-o" ]]; do shift || exit 1; done
  printf '%s' "$body" > "$2"
  printf '%s %s' "$status" "$type"
fi`,
      )

      const result = run('smoke-test.sh', root, bin, {
        IMAGE_REPOSITORY: 'local/fixture',
        IMAGE_TAG: 'sha',
        RUNNER_TEMP: root,
        DOCKER_LOG: dockerLog,
        SMOKE_HTML: html,
        SMOKE_ROBOTS_STATUS: robotsStatus ?? '200',
        SMOKE_CONFIG_TYPE: configType ?? 'application/javascript; charset=utf-8',
        SMOKE_CONFIG:
          config ?? 'window.dispatchEvent(new Event("voucha:runtime-public-config-ready"))',
        SMOKE_HEALTH: health ?? '<html><span>ok</span></html>',
      })

      expect(result.status).toBe(status)
      expect(result.stdout).toContain(message)
      expect(readFileSync(dockerLog, 'utf8')).toContain('run -d -p 4171:3000')
      expect(readFileSync(dockerLog, 'utf8').includes('exec fixture-container node -e')).toBe(
        loopbackChecked,
      )
      expect(readFileSync(dockerLog, 'utf8')).toContain('stop fixture-container')
      expect(readFileSync(dockerLog, 'utf8')).toContain('rm fixture-container')
    },
  )
})

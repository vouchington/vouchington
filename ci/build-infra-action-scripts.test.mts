import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'
import { parse as parseYaml } from 'yaml'

const fixtures: string[] = []

function createFixture(): { root: string; bin: string } {
  const root = mkdtempSync(join(tmpdir(), 'build-infra-action-'))
  fixtures.push(root)
  const bin = join(root, 'bin')
  mkdirSync(bin)
  return { root, bin }
}

function writeExecutable(path: string, source: string | readonly string[]): void {
  const body = typeof source === 'string' ? source : source.join('\n')
  writeFileSync(path, `#!/usr/bin/env bash\nset -euo pipefail\n${body}\n`, { mode: 0o755 })
}

function runScript(script: string, root: string, bin: string, env: Record<string, string> = {}) {
  return spawnSync('/bin/bash', [resolve(script)], {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      ...env,
      PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`,
      GITHUB_STEP_SUMMARY: join(root, 'github-step-summary'),
    },
  })
}

function actionScript(actionPath: string, stepName: string): string {
  const action = parseYaml(readFileSync(resolve(actionPath), 'utf8')) as {
    runs?: { steps?: Array<{ name?: string; run?: string }> }
  }
  const step = action.runs?.steps?.find(candidate => candidate.name === stepName)
  const match = step?.run && /^bash "\$GITHUB_WORKSPACE\/(.+)"$/.exec(step.run)
  if (!match) throw new TypeError(`${actionPath} step ${stepName} must run a workspace script`)
  return match[1]
}

const scripts = {
  mode: actionScript(
    '.github/actions/build-web-targets/action.yml',
    'Validate shared build cache mode',
  ),
  restored: actionScript(
    '.github/actions/build-web-targets/action.yml',
    'Validate restored web build runtime paths',
  ),
  build: actionScript('.github/actions/build-web-targets/action.yml', 'Build web targets'),
}

describe('composite build infrastructure shell scripts', () => {
  afterEach(() => {
    for (const fixture of fixtures.splice(0)) rmSync(fixture, { recursive: true, force: true })
  })

  it('wires the composite steps to the shell scripts covered here', () => {
    expect([scripts.mode, scripts.restored, scripts.build]).toEqual([
      'ci/build-infra/validate-shared-build-cache-mode.sh',
      'ci/build-infra/validate-restored-web-targets.sh',
      'ci/build-infra/build-web-targets.sh',
    ])
  })

  it.each(['producer', 'consumer'] as const)('accepts the %s cache mode', mode => {
    const { root, bin } = createFixture()
    const result = runScript(scripts.mode, root, bin, {
      SHARED_BUILD_CACHE_MODE: mode,
    })

    expect(result.status).toBe(0)
    expect(result.stderr).toBe('')
  })

  it('rejects an unknown cache mode and includes the supplied value in the diagnostic', () => {
    const { root, bin } = createFixture()
    const result = runScript(scripts.mode, root, bin, {
      SHARED_BUILD_CACHE_MODE: 'invalid-mode',
    })

    expect(result.status).toBe(1)
    expect(result.stderr).toBe(
      'shared-build-cache-mode must be producer or consumer; got invalid-mode\n',
    )
  })

  it('marks the restored cache complete only after a successful bounded manifest check', () => {
    const { root, bin } = createFixture()
    const output = join(root, 'github-output')
    const argsLog = join(root, 'python-args')
    writeExecutable(
      join(bin, 'python3'),
      'printf \'%s\\n\' "$*" >> "$PYTHON_ARGS_LOG"\nexit "${PYTHON_EXIT:-0}"\n',
    )
    writeFileSync(output, '')
    const baseEnv = { GITHUB_WORKSPACE: root, GITHUB_OUTPUT: output, PYTHON_ARGS_LOG: argsLog }

    const hit = runScript(scripts.restored, root, bin, {
      ...baseEnv,
      CACHE_HIT: 'true',
      PYTHON_EXIT: '0',
    })
    expect(hit.status).toBe(0)
    expect(readFileSync(output, 'utf8')).toBe('complete=true\n')
    expect(readFileSync(argsLog, 'utf8')).toBe(
      `${root}/node_modules/vouchington-tooling/scripts/run-bounded.py 30 node ci/web-build-cache-manifest.mts verify\n`,
    )

    writeFileSync(output, '')
    const miss = runScript(scripts.restored, root, bin, {
      ...baseEnv,
      CACHE_HIT: 'false',
    })
    expect(miss.status).toBe(0)
    expect(readFileSync(output, 'utf8')).toBe('complete=false\n')
    expect(readFileSync(argsLog, 'utf8')).toContain('ci/web-build-cache-manifest.mts verify\n')
    expect(readFileSync(argsLog, 'utf8').match(/run-bounded\.py/g)).toHaveLength(1)

    writeFileSync(output, '')
    const invalid = runScript(scripts.restored, root, bin, {
      ...baseEnv,
      CACHE_HIT: 'true',
      PYTHON_EXIT: '7',
    })
    expect(invalid.status).toBe(0)
    expect(readFileSync(output, 'utf8')).toBe('complete=false\n')
  })

  it('sources the workspace env file, then applies the existing build overrides and deadline', () => {
    const { root, bin } = createFixture()
    const envLog = join(root, 'python-env')
    writeFileSync(
      join(root, '.env'),
      'FROM_DOTENV=loaded\nNEXT_TEST_BUILD=1\nNEXT_PUBLIC_ASSET_PREFIX=from-dotenv\n',
    )
    writeExecutable(join(bin, 'python3'), [
      'printf "args=%s\\n" "$*" >> "$PYTHON_ENV_LOG"',
      'printf "dotenv=%s\\nnext_test=%s\\nasset_prefix=<%s>\\ncache_enabled=%s\\ntimings=%s\\n" "$FROM_DOTENV" "$NEXT_TEST_BUILD" "$NEXT_PUBLIC_ASSET_PREFIX" "$WEB_BUILD_FS_CACHE_ENABLED" "$VOUCHINGTON_SETUP_WEB_TIMINGS_JSON" >> "$PYTHON_ENV_LOG"',
    ])
    const result = runScript(scripts.build, root, bin, {
      GITHUB_WORKSPACE: root,
      PYTHON_ENV_LOG: envLog,
      WEB_BUILD_FS_CACHE_ENABLED: 'true',
      VOUCHINGTON_SETUP_WEB_TIMINGS_JSON: '/runner/temp/web-build-timings.json',
    })

    expect(result.status).toBe(0)
    expect(readFileSync(envLog, 'utf8')).toBe(
      [
        `args=${root}/node_modules/vouchington-tooling/scripts/run-bounded.py 300 node ci/setup-web-integration.mts`,
        'dotenv=loaded',
        'next_test=0',
        'asset_prefix=<>',
        'cache_enabled=true',
        'timings=/runner/temp/web-build-timings.json',
        '',
      ].join('\n'),
    )
  })
})

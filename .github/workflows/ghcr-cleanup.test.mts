import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'

const main = 'a'.repeat(40)
function version(id: number, day: number, tags: string[]) {
  const date = new Date(Date.UTC(2020, 0, day)).toISOString().replace('.000', '')
  return {
    id,
    name: `digest-${id}`,
    created_at: date,
    updated_at: date,
    metadata: { container: { tags } },
  }
}

function cleanup(apply: boolean, limit: number, fail = false) {
  const dir = mkdtempSync(join(tmpdir(), 'ghcr-'))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  symlinkSync(resolve(import.meta.dirname, '../..'), join(dir, 'vouchington-tooling'))
  function stub(name: string, body: string) {
    writeFileSync(join(dir, name), `#!/bin/bash\nset -eu\n${body}`, { mode: 0o755 })
  }
  stub('git', `if [[ $1 == rev-parse ]]; then echo false; else echo ${main}; fi`)
  stub('sleep', 'exit 0')
  const writes = join(dir, 'writes')
  writeFileSync(writes, '')
  stub(
    'gh',
    `if [[ $2 == --paginate ]]; then cat "$RUNNER_TEMP/pages"
    elif [[ $3 == DELETE ]]; then echo "$4" >> "$RUNNER_TEMP/writes"
    else exit 2; fi`,
  )
  stub(
    'curl',
    `cat >/dev/null
    if [[ $* == *token* ]]; then echo '{"token":"test"}'
    elif [[ $* == *digest-9 ]]; then if [[ ${fail} == true ]]; then exit 1; fi
      echo '{"manifests":[{"digest":"digest-5"}]}'
    else echo '{}'; fi`,
  )
  const pages = [
    [version(9, 20, [`sha-${main}`]), version(1, 8, [`sha-${main}`]), version(5, 1, [])],
    [
      version(3, 3, [`sha-${'b'.repeat(40)}`]),
      version(2, 5, [`sha-${main}`]),
      version(4, 2, []),
      version(6, 17, ['latest']),
      version(7, 19, [`sha-${main}`, 'keep']),
      { ...version(8, 18, [`sha-${'c'.repeat(40)}`]), updated_at: '2099-01-01T00:00:00Z' },
    ],
  ]
  writeFileSync(join(dir, 'pages'), pages.map(page => JSON.stringify(page)).join('\n'))
  const result = spawnSync('bash', [join(import.meta.dirname, 'ghcr-cleanup-prune-packages.sh')], {
    encoding: 'utf8',
    env: {
      PATH: `${dir}:${process.env.PATH}`,
      TMPDIR: dir,
      RUNNER_TEMP: dir,
      GH_TOKEN: 'test',
      GHCR_OWNER: 'test',
      GHCR_PACKAGES: 'api web',
      GHCR_KEEP_MAIN: '1',
      GHCR_UNMERGED_MIN_AGE_DAYS: '7',
      GHCR_DELETE_LIMIT: String(limit),
      APPLY: String(apply),
    },
  })
  return { ...result, writes: readFileSync(writes, 'utf8') }
}

describe('GHCR cleanup', () => {
  it('shares a bounded batch across packages oldest first across pages and retention classes', () => {
    const result = cleanup(true, 3)
    expect(result.status).toBe(0)
    expect(result.writes.trim().split('\n')).toEqual([
      'orgs/test/packages/container/api/versions/3',
      'orgs/test/packages/container/web/versions/3',
      'orgs/test/packages/container/api/versions/2',
    ])
    expect(result.stdout).toContain('budget exhausted')
    expect(result.stdout).toContain('api: 2 eligible')
    expect(result.stdout).toContain('web: 3 eligible')
  })

  it('dry runs without writes and keeps protected images and referenced attachments', () => {
    const result = cleanup(false, 20)
    expect(result.status).toBe(0)
    expect(result.writes).toBe('')
    expect(result.stdout.match(/would delete api\/\d+/g)).toEqual([
      'would delete api/3',
      'would delete api/2',
      'would delete api/1',
      'would delete api/4',
    ])
  })

  it('fails before any writes when a surviving manifest cannot be read', () => {
    const result = cleanup(true, 3, true)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('Could not read manifest')
    expect(result.writes).toBe('')
  })
})

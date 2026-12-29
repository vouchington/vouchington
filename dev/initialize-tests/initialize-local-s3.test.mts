import { execFileSync } from 'node:child_process'
import { dirname } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  initializeBashArgs,
  makeWorktreeDir,
  worktreeEnvAssignments,
} from '../test-helpers/initialize.mts'
import { buckets } from '../local-s3.mts'
import { runProcess } from '../test-helpers/run-process.mts'

// Resolve the runtime before swapping HOME so a version-manager shim keeps its installed tools.
const bun = process.versions.bun
  ? process.execPath
  : execFileSync('bun', ['--no-env-file', '-e', 'console.log(process.execPath)'], {
      encoding: 'utf8',
    }).trim()

describe('local web initialization', () => {
  async function runFromEmptyHome(command: string, mode = 'web', real = false) {
    const cwd = await makeWorktreeDir('seed')
    const result = await runProcess(
      'bash',
      initializeBashArgs(`
    ${worktreeEnvAssignments('seed')}
    DB_NAME=voucha_tmp_seed
    MODE=${mode}
    write_worktree_env >/dev/null
    source .env
    ${command}
  `),
      {
        cwd,
        env: {
          HOME: dirname(cwd),
          BUN_BIN: bun,
          ...(real ? { LOCAL_S3: 'real' } : {}),
          PATH: process.env.PATH,
          AWS_IGNORE_CONFIGURED_ENDPOINT_URLS: 'true',
          AWS_EC2_METADATA_DISABLED: 'true',
        },
      },
    )
    expect(result.stderr).toBe('')
    expect(result.code).toBe(0)
    return result.stdout
  }

  const names = Object.keys(buckets).map(name => `S3_BUCKET_${name}`)
  const realSettings = ['LOCAL_S3=real', ...names.map(name => `${name}=development-${name}`)].join(
    '\n',
  )
  const switchMode = `
    if [ "$MODE" = web ]; then validate_web_bucket_names; fi
    if [ -f "$HOME/voucha.env" ]; then
      set -a
      source "$HOME/voucha.env"
      set +a
    fi
    write_worktree_env >/dev/null
    source .env
  `

  it('removes the closed endpoint before loading real buckets in the same shell', async () => {
    const output = await runFromEmptyHome(`
      test "$AWS_ENDPOINT_URL_S3" = https://127.0.0.1:1
      printf '%s\n' '${realSettings}' > "$HOME/voucha.env"
      ${switchMode}
      test "$LOCAL_S3" = real
      test -z "\${AWS_ENDPOINT_URL_S3+x}\${AWS_IGNORE_CONFIGURED_ENDPOINT_URLS+x}"
      for name in ${names.join(' ')}; do test "\${!name}" = "development-$name"; done
      env -i PATH="$PATH" node --env-file=.env -e 'if (process.env.LOCAL_S3 !== "real" || process.env.NODE_ENV !== "development") process.exit(1)'
      echo real
    `)
    expect(output.trim()).toBe('real')
  })

  it('clears every synthetic name when switching to backend in one shell', async () => {
    const output = await runFromEmptyHome(`
      MODE=backend
      ${switchMode}
      test -z "\${AWS_ENDPOINT_URL_S3+x}\${AWS_IGNORE_CONFIGURED_ENDPOINT_URLS+x}\${LOCAL_S3+x}"
      for name in ${names.join(' ')}; do test -z "\${!name+x}"; done
      echo backend
    `)
    expect(output.trim()).toBe('backend')
  })

  it('preserves an intentional custom endpoint and its policy', async () => {
    const output = await runFromEmptyHome(`
      export AWS_ENDPOINT_URL_S3=https://127.0.0.1:1234 AWS_IGNORE_CONFIGURED_ENDPOINT_URLS=true
      printf '%s\n' '${realSettings}' > "$HOME/voucha.env"
      ${switchMode}
      test "$AWS_ENDPOINT_URL_S3" = https://127.0.0.1:1234
      test "$AWS_IGNORE_CONFIGURED_ENDPOINT_URLS" = true
      echo custom
    `)
    expect(output.trim()).toBe('custom')
  })

  it('overrides a sourced real mode when the home explicitly selects the emulator', async () => {
    const output = await runFromEmptyHome(`
      printf '%s\n' '${realSettings}' > "$HOME/voucha.env"
      ${switchMode}
      test "$LOCAL_S3" = real
      printf '%s\n' LOCAL_S3=emulator > "$HOME/voucha.env"
      ${switchMode}
      test "$LOCAL_S3" = emulator
      test "$AWS_ENDPOINT_URL_S3" = https://127.0.0.1:1
      test "$AWS_IGNORE_CONFIGURED_ENDPOINT_URLS" = false
      ${Object.entries(buckets)
        .map(([name, value]) => `test "$S3_BUCKET_${name}" = "${value}"`)
        .join('\n')}
      echo emulator
    `)
    expect(output.trim()).toBe('emulator')
  })

  it('keeps both dual-stack clients and the image Lambda off AWS without a preload', async () => {
    const output = await runFromEmptyHome(`
    export AWS_ACCESS_KEY_ID=fake AWS_SECRET_ACCESS_KEY=fake
    cd "$REPO_ROOT/backend/modules/aws"
    node --input-type=module <<'NODE'
import assert from 'node:assert/strict'
import { GetObjectCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { S3Buckets, S3ImagesClient, S3ImageUploadsClient } from './s3.mts'
import { createS3Client } from '../../../lambdas/image-resize/s3/client.mts'
import { buckets } from '../../../dev/local-s3.mts'
assert.deepEqual(Object.values(S3Buckets).sort(), Object.values(buckets).sort())
const sign = (client, Bucket) => getSignedUrl(client, new GetObjectCommand({Bucket, Key:'probe'}))
await assert.rejects(sign(S3ImagesClient, S3Buckets.images), /dual-stack.*custom endpoint/)
await assert.rejects(sign(S3ImageUploadsClient, S3Buckets.imageUploads), /dual-stack.*custom endpoint/)
const lambda = createS3Client({bucket:S3Buckets.images, region:'us-west-2'})
const signed = await sign(lambda, S3Buckets.images)
assert.equal(new URL(signed).origin, 'https://127.0.0.1:1')
console.log('checked endpoints')
NODE
    `)
    expect(output).toContain('checked endpoints')
  })

  it.each(['backend', 'web'])(
    'does not set emulator defaults in %s mode with the existing AWS path',
    async mode => {
      const output = await runFromEmptyHome(
        `
      test -z "\${AWS_ENDPOINT_URL_S3:-}"
      test -z "\${S3_BUCKET_IMAGES:-}"
      echo unchanged
    `,
        mode,
        mode === 'web',
      )
      expect(output.trim()).toBe('unchanged')
    },
  )

  it('loads the development seed from a home with no bucket settings', async () => {
    const output = await runFromEmptyHome(`
      cd "$REPO_ROOT/backend/scripts"
      "$BUN_BIN" --no-env-file --eval 'await import("@voucha/scripts/seed"); console.log("seed imports loaded"); process.exit(0)'
    `)
    expect(output).toContain('seed imports loaded')
  })
})

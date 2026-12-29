import { execFileSync } from 'node:child_process'
import { dirname } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  initializeBashArgs,
  makeWorktreeDir,
  worktreeEnvAssignments,
} from '../test-helpers/initialize.mts'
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

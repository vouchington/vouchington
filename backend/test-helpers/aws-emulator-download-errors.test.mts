import { createHash } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ensureAwsEmulatorBinary } from '@vouchington/aws/testing'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseDigestMismatch } from './aws-emulator-download-errors.mts'

const PINNED = 'e'.repeat(64)
const BODY = 'not the pinned package'

describe('AWS Emulator digest mismatch contract', () => {
  let cacheDir: string

  beforeEach(async () => {
    cacheDir = await mkdtemp(join(tmpdir(), 'aws-emulator-contract-'))
  })

  afterEach(async () => {
    await rm(cacheDir, { recursive: true, force: true })
  })

  // The retry recognizes the package's mismatch by its message; a rewording fails here, not by
  // silently turning the retry off.
  it("recognizes the package's own digest mismatch error", async () => {
    const failure = await ensureAwsEmulatorBinary({
      pin: { version: '0.0.0', sha256: { amd64: PINNED, arm64: PINNED } },
      cacheDir,
      target: 'amd64',
      fetch: () => Promise.resolve(new Response(BODY)),
    }).catch((err: unknown) => err)
    expect(parseDigestMismatch(failure)).toEqual({
      actual: createHash('sha256').update(BODY).digest('hex'),
      expected: PINNED,
    })
  })
})

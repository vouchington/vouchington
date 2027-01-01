import { CreateBucketCommand, S3Client, type S3ClientConfig } from '@aws-sdk/client-s3'
import { join, resolve } from 'node:path'
import undici from 'undici/index.js'
import {
  debArch,
  ensureAwsEmulatorBinary,
  startAwsEmulator,
  type RunningAwsEmulator,
} from '@vouchington/aws/testing'
import { assertPinnedBinary, discardMismatchedBinary } from './aws-emulator-cache.mts'
import { forwardClockEnv, startForwardClockAwsEmulator } from './aws-emulator-forward-clock.mts'
import { ensureAwsEmulatorImage } from './aws-emulator-image.mts'
import { AWS_EMULATOR_PACKAGE_PIN, pinnedBinarySha256 } from './aws-emulator-pin.mts'

// macOS cannot run the Linux binary, so it runs inside the mirrored Debian Node image.
const LINUX_RUNTIME_IMAGE =
  'ghcr.io/vouchington/dependency-node:26-trixie-slim@sha256:36793bcbb160a6a16cede1e62b93f84e26b78a972a8a4c0b879c1c12f22761ec'

const cacheDir = resolve(import.meta.dirname, '..', '..', '.cache', 'aws-emulator')
// The package extracts its binary to <cacheDir>/<version>/<amd64|arm64>.
const packageDir = join(
  cacheDir,
  AWS_EMULATOR_PACKAGE_PIN.version,
  process.arch === 'arm64' ? 'arm64' : 'amd64',
)

// A healthy download and start finishes in 18-20s on a CI runner. A stalled download fails fast
// instead of sitting until the package's own deadline and failing the shard's global setup with no
// test file started (run 45776409861, shard 7): two attempts of at most 30s without bytes each,
// inside a 90s budget that also covers extraction.
const DOWNLOAD_ATTEMPTS = 2
const DOWNLOAD_STALL_TIMEOUT_MS = 30_000
const DOWNLOAD_DEADLINE_MS = 90_000

function packageOptionsFor(dispatcher: undici.Dispatcher, cancel?: AbortSignal) {
  return {
    pin: AWS_EMULATOR_PACKAGE_PIN,
    cacheDir,
    fetch: (url: string, init: { signal: AbortSignal }) =>
      undici.fetch(url, { dispatcher, signal: init.signal }) as unknown as Promise<Response>,
    signal: cancel,
    attempts: DOWNLOAD_ATTEMPTS,
    stallTimeoutMs: DOWNLOAD_STALL_TIMEOUT_MS,
    deadlineMs: DOWNLOAD_DEADLINE_MS,
  }
}

/**
 * Downloads and verifies the pinned binary without starting it, so a run whose clock is shifted
 * (forward-clock) finds it cached instead of failing TLS certificate validation mid-run.
 */
export async function ensureVouchaAwsEmulatorBinary(): Promise<void> {
  const binarySha256 = pinnedBinarySha256(AWS_EMULATOR_PACKAGE_PIN, debArch())
  await discardMismatchedBinary(packageDir, binarySha256)
  const dispatcher = new undici.EnvHttpProxyAgent()
  try {
    await ensureAwsEmulatorBinary(packageOptionsFor(dispatcher))
    await assertPinnedBinary(packageDir, binarySha256)
  } finally {
    await dispatcher.destroy()
  }
}

/**
 * Starts the pinned emulator; the package download honors HTTPS_PROXY where a sandbox needs one.
 * The package retries and bounds the download, see `ensureAwsEmulatorBinary`; `cancel` stops it
 * when the test run closes. The extracted binary, cached or fresh, must match the digest pinned in
 * source before it is started: a cached mismatch is deleted and downloaded again, a fresh one
 * fails the start.
 */
export async function startVouchaAwsEmulator(
  cancel?: AbortSignal,
  namePrefix = 'voucha-aws-emulator',
): Promise<RunningAwsEmulator> {
  const binarySha256 = pinnedBinarySha256(AWS_EMULATOR_PACKAGE_PIN, debArch())
  await discardMismatchedBinary(packageDir, binarySha256)
  const dispatcher = new undici.EnvHttpProxyAgent()
  const packageOptions = packageOptionsFor(dispatcher, cancel)
  try {
    await ensureAwsEmulatorBinary(packageOptions)
    // The package returns the cached binary from here on, so it is checked before it is started.
    await assertPinnedBinary(packageDir, binarySha256)
    // A forward-clock run starts the emulator on the same shifted clock as the test process.
    const shift = forwardClockEnv()
    if (shift) return await startForwardClockAwsEmulator(join(packageDir, 'aws-emulator'), shift)
    if (process.platform === 'darwin' && !process.env.CI) {
      await ensureAwsEmulatorImage(LINUX_RUNTIME_IMAGE, cancel)
    }
    // The dispatcher stays alive through the start: the package downloads again if the binary
    // has vanished since the check above.
    return await startAwsEmulator({
      package: packageOptions,
      dockerImage: LINUX_RUNTIME_IMAGE,
      namePrefix,
    })
  } finally {
    // close() waits for a stalled request to finish; destroy() ends it now.
    await dispatcher.destroy()
  }
}

/** Create buckets on a fresh, private emulator before exposing it to clients. */
export async function provisionS3Buckets(
  options: S3ClientConfig,
  names: string[],
  signal: AbortSignal,
) {
  const client = new S3Client(options)
  try {
    await Promise.all(
      names.map(Bucket =>
        client.send(new CreateBucketCommand({ Bucket }), { abortSignal: signal }),
      ),
    )
  } finally {
    client.destroy()
  }
}

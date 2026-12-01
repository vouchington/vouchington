import { join, resolve } from 'node:path'
import undici from 'undici'
import {
  debArch,
  ensureAwsEmulatorBinary,
  startAwsEmulator,
  type RunningAwsEmulator,
} from '@vouchington/aws/testing'
import { assertPinnedBinary, discardMismatchedBinary } from './aws-emulator-cache.mts'
import { AWS_EMULATOR_PACKAGE_PIN, pinnedBinarySha256 } from './aws-emulator-pin.mts'
import { startWithDownloadRetry } from './aws-emulator-download-attempts.mts'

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

/**
 * Starts the pinned emulator; the package download honors HTTPS_PROXY where a sandbox needs one.
 * A download that stalls or hits a transient failure is cancelled and started again, see
 * `startWithDownloadRetry`; `cancel` stops it when the test run closes. The extracted binary, cached
 * or fresh, must match the digest pinned in source before it is started: a cached mismatch is
 * deleted and downloaded again, a fresh one fails the start.
 */
export async function startVouchaAwsEmulator(cancel?: AbortSignal): Promise<RunningAwsEmulator> {
  const binarySha256 = pinnedBinarySha256(AWS_EMULATOR_PACKAGE_PIN, debArch())
  await discardMismatchedBinary(packageDir, binarySha256)
  return startWithDownloadRetry(
    async attempt => {
      const dispatcher = new undici.EnvHttpProxyAgent()
      try {
        const options = {
          pin: AWS_EMULATOR_PACKAGE_PIN,
          cacheDir,
          fetch: attempt.track(
            (url: string, init: { signal: AbortSignal }) =>
              undici.fetch(url, {
                dispatcher,
                signal: AbortSignal.any([init.signal, attempt.signal]),
              }) as unknown as Promise<Response>,
          ),
        }
        // Extract first so the binary is checked before the package starts it.
        await ensureAwsEmulatorBinary(options)
        await assertPinnedBinary(packageDir, binarySha256)
        return await startAwsEmulator({
          package: options,
          dockerImage: LINUX_RUNTIME_IMAGE,
          namePrefix: 'voucha-aws-emulator',
        })
      } finally {
        // close() waits for a stalled request to finish; destroy() ends it now.
        await dispatcher.destroy()
      }
    },
    { cancel },
  )
}

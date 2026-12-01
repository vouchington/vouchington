import { createHash } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'

const BINARY = 'aws-emulator'

async function sha256File(path: string): Promise<string> {
  const hash = createHash('sha256')
  await pipeline(createReadStream(path), hash)
  return hash.digest('hex')
}

/**
 * The package trusts a cached binary on its existence alone; its digest check covers only the
 * downloaded .deb. A binary whose digest differs from the pinned one is deleted so the package
 * downloads and verifies a fresh one.
 */
export async function discardMismatchedBinary(
  packageDir: string,
  expectedSha256: string,
): Promise<void> {
  const binary = join(packageDir, BINARY)
  if (!existsSync(binary) || (await sha256File(binary)) === expectedSha256) return
  await rm(packageDir, { recursive: true, force: true })
}

/** Fails, and deletes the package directory, when the binary is not the pinned one. */
export async function assertPinnedBinary(
  packageDir: string,
  expectedSha256: string,
): Promise<void> {
  const actual = await sha256File(join(packageDir, BINARY))
  if (actual === expectedSha256) return
  await rm(packageDir, { recursive: true, force: true })
  throw new Error(`AWS Emulator binary digest ${actual} does not match pinned ${expectedSha256}`)
}

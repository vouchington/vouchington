import { createHash } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'

const BINARY = 'aws-emulator'
const DIGEST_FILE = 'aws-emulator.sha256'

async function sha256File(path: string): Promise<string> {
  const hash = createHash('sha256')
  await pipeline(createReadStream(path), hash)
  return hash.digest('hex')
}

/**
 * The package trusts a cached binary on its existence alone; its digest check covers only the
 * downloaded .deb. A restored CI cache is the only way a binary arrives without that check, so
 * its digest is recorded beside it when this process first sees it extracted, and compared on
 * the next run. A binary that differs from the record, or has none, is deleted so the package
 * downloads and verifies a fresh one.
 */
export async function discardUnverifiedBinary(packageDir: string): Promise<void> {
  if (!existsSync(join(packageDir, BINARY))) return
  const recorded = await readFile(join(packageDir, DIGEST_FILE), 'utf8').catch(() => undefined)
  if (recorded?.trim() === (await sha256File(join(packageDir, BINARY)))) return
  await rm(packageDir, { recursive: true, force: true })
}

/** Records the digest of a binary the package just downloaded, verified and extracted, if any. */
export async function recordBinaryDigest(packageDir: string): Promise<void> {
  if (!existsSync(join(packageDir, BINARY)) || existsSync(join(packageDir, DIGEST_FILE))) return
  await writeFile(join(packageDir, DIGEST_FILE), await sha256File(join(packageDir, BINARY)))
}

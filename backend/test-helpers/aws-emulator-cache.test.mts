import { createHash } from 'node:crypto'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { assertPinnedBinary, discardMismatchedBinary } from './aws-emulator-cache.mts'
import { AWS_EMULATOR_PACKAGE_PIN, pinnedBinarySha256 } from './aws-emulator-pin.mts'

const sha256 = (content: string) => createHash('sha256').update(content).digest('hex')

describe('AWS Emulator cached binary', () => {
  let packageDir: string
  beforeEach(async () => {
    packageDir = await mkdtemp(join(tmpdir(), 'aws-emulator-cache-'))
  })
  afterEach(async () => {
    await rm(packageDir, { recursive: true, force: true })
  })

  it('keeps a binary that matches the pinned digest', async () => {
    await writeFile(join(packageDir, 'aws-emulator'), 'binary')
    await discardMismatchedBinary(packageDir, sha256('binary'))
    expect(await readdir(packageDir)).toContain('aws-emulator')
  })

  it('deletes a tampered binary even beside a digest file that matches it', async () => {
    await writeFile(join(packageDir, 'aws-emulator'), 'tampered')
    await writeFile(join(packageDir, 'aws-emulator.sha256'), sha256('tampered'))
    await discardMismatchedBinary(packageDir, sha256('binary'))
    await expect(readdir(packageDir)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('leaves a directory with no binary alone', async () => {
    await discardMismatchedBinary(packageDir, sha256('binary'))
    expect(await readdir(packageDir)).toEqual([])
  })

  it('accepts a freshly extracted binary that matches the pin', async () => {
    await writeFile(join(packageDir, 'aws-emulator'), 'binary')
    await expect(assertPinnedBinary(packageDir, sha256('binary'))).resolves.toBeUndefined()
  })

  it('rejects and deletes a freshly extracted binary that does not match the pin', async () => {
    await writeFile(join(packageDir, 'aws-emulator'), 'tampered')
    await expect(assertPinnedBinary(packageDir, sha256('binary'))).rejects.toThrow(
      /does not match pinned/,
    )
    await expect(readdir(packageDir)).rejects.toMatchObject({ code: 'ENOENT' })
  })
})

describe('AWS Emulator binary pin', () => {
  it('has a binary digest for every architecture of the pinned version', () => {
    expect(pinnedBinarySha256(AWS_EMULATOR_PACKAGE_PIN, 'amd64')).toMatch(/^[0-9a-f]{64}$/)
    expect(pinnedBinarySha256(AWS_EMULATOR_PACKAGE_PIN, 'arm64')).toMatch(/^[0-9a-f]{64}$/)
  })

  it('names the missing pin when the version is bumped without the binary digests', () => {
    const bumped = { ...AWS_EMULATOR_PACKAGE_PIN, version: '1.0.323' }
    expect(() => pinnedBinarySha256(bumped, 'amd64')).toThrow(
      'AWS Emulator binary sha256 pin missing for version 1.0.323 (amd64)',
    )
  })
})

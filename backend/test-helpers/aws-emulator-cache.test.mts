import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { discardUnverifiedBinary, recordBinaryDigest } from './aws-emulator-cache.mts'

describe('AWS Emulator cached binary', () => {
  let packageDir: string
  beforeEach(async () => {
    packageDir = await mkdtemp(join(tmpdir(), 'aws-emulator-cache-'))
  })
  afterEach(async () => {
    await rm(packageDir, { recursive: true, force: true })
  })

  it('keeps a binary whose recorded digest still matches', async () => {
    await writeFile(join(packageDir, 'aws-emulator'), 'binary')
    await recordBinaryDigest(packageDir)
    await discardUnverifiedBinary(packageDir)
    expect(await readdir(packageDir)).toContain('aws-emulator')
  })

  it('deletes a binary that changed after its digest was recorded', async () => {
    await writeFile(join(packageDir, 'aws-emulator'), 'binary')
    await recordBinaryDigest(packageDir)
    await writeFile(join(packageDir, 'aws-emulator'), 'tampered')
    await discardUnverifiedBinary(packageDir)
    await expect(readdir(packageDir)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('deletes a binary that has no recorded digest', async () => {
    await writeFile(join(packageDir, 'aws-emulator'), 'binary')
    await discardUnverifiedBinary(packageDir)
    await expect(readdir(packageDir)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('removes the leftovers of an interrupted extraction with an unrecorded binary', async () => {
    await writeFile(join(packageDir, 'aws-emulator'), 'binary')
    await mkdir(join(packageDir, 'staging-abc123'))
    await writeFile(join(packageDir, 'staging-abc123', 'aws-emulator.deb'), 'partial')
    await discardUnverifiedBinary(packageDir)
    await expect(readdir(packageDir)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('leaves a directory with no binary alone', async () => {
    await discardUnverifiedBinary(packageDir)
    await recordBinaryDigest(packageDir)
    expect(await readdir(packageDir)).toEqual([])
  })
})

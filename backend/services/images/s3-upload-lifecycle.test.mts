import { createHash, randomUUID } from 'node:crypto'
import { mkdtempDisposable, open, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { HeadObjectCommand } from '@aws-sdk/client-s3'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { S3Buckets } from '@modules/aws'
import { useMissingS3Bucket } from '@voucha/test-helpers/missing-s3-bucket'
import {
  emulatorS3,
  putS3Object,
  readS3ObjectBytes,
  s3ObjectExists,
} from '@voucha/test-helpers/aws-emulator-s3'
import {
  deleteImageObjectFromS3,
  deleteImageUploadSourceFromS3,
  getImageUploadSourceFromS3,
  promoteFrozenImageToS3,
} from './s3-upload-lifecycle.mts'

// Every key derives from fresh random content or ids: the emulator is shared by concurrent forks.
async function frozenFile(label: string) {
  const directory = await mkdtempDisposable(join(tmpdir(), 'image-promotion-'))
  onTestFinished(() => directory.remove())
  const filename = join(directory.path, 'frozen')
  const bytes = Buffer.from(`${label} ${randomUUID()}`)
  await writeFile(filename, bytes)
  return { filename, bytes, sha256: createHash('sha256').update(bytes).digest() }
}

async function storedObjects(objects: ReadonlyArray<{ Bucket: string; Key: string }>) {
  return (
    await Promise.all(
      objects.map(async object =>
        (await s3ObjectExists(object.Bucket, object.Key)) ? [object] : [],
      ),
    )
  ).flat()
}

async function seed(objects: ReadonlyArray<{ Bucket: string; Key: string }>) {
  await Promise.all(objects.map(object => putS3Object({ ...object, Body: 'stored' })))
}

describe('image upload S3 lifecycle', () => {
  it('reads marked upload sources from private staging', async () => {
    const id = randomUUID()
    await putS3Object({ Bucket: S3Buckets.imageUploads, Key: id, Body: 'staged' })

    const source = await getImageUploadSourceFromS3({
      id,
      s3_key: 'upload-key',
      upload_staged_at: new Date(),
    })

    await expect(source.Body?.transformToString()).resolves.toBe('staged')
  })

  it('creates immutable final objects conditionally from the frozen file', async () => {
    const { filename, bytes, sha256 } = await frozenFile('immutable image')
    const s3Key = `${sha256.toString('hex')}-${randomUUID()}`

    const result = await promoteFrozenImageToS3(s3Key, {
      filename,
      sha256,
      contentType: 'image/png',
    })

    expect(result).toEqual({ created: true, s3Key })
    await expect(readS3ObjectBytes(S3Buckets.images, s3Key)).resolves.toEqual(bytes)
    await expect(
      emulatorS3().send(new HeadObjectCommand({ Bucket: S3Buckets.images, Key: s3Key })),
    ).resolves.toMatchObject({ ContentType: 'image/png' })
    expect(await readFile(filename)).toEqual(bytes)
  })

  it('disposes the frozen file handle when S3 rejects the upload', async () => {
    const { filename, sha256 } = await frozenFile('immutable image')
    const s3Key = `${sha256.toString('hex')}-${randomUUID()}`
    const probe = await open(filename, 'r')
    const fileHandlePrototype = Object.getPrototypeOf(probe) as {
      [Symbol.asyncDispose]: () => Promise<void>
    }
    await probe.close()
    const dispose = vi.spyOn(fileHandlePrototype, Symbol.asyncDispose)
    onTestFinished(() => dispose.mockRestore())
    useMissingS3Bucket('images')

    await expect(promoteFrozenImageToS3(s3Key, { filename, sha256 })).rejects.toMatchObject({
      name: 'NoSuchBucket',
    })
    expect(dispose).toHaveBeenCalledOnce()
  })

  it('accepts an existing final object only when its bytes match', async () => {
    const { filename, bytes, sha256 } = await frozenFile('same image')
    const s3Key = `${sha256.toString('hex')}-${randomUUID()}`
    await putS3Object({ Bucket: S3Buckets.images, Key: s3Key, Body: bytes })

    await expect(promoteFrozenImageToS3(s3Key, { filename, sha256 })).resolves.toEqual({
      created: false,
      s3Key,
    })
    await expect(readS3ObjectBytes(S3Buckets.images, s3Key)).resolves.toEqual(bytes)
  })

  it('rejects a mismatched existing final object without overwriting it', async () => {
    const { filename, sha256 } = await frozenFile('expected image')
    const s3Key = `${sha256.toString('hex')}-${randomUUID()}`
    await putS3Object({ Bucket: S3Buckets.images, Key: s3Key, Body: 'different image' })

    await expect(promoteFrozenImageToS3(s3Key, { filename, sha256 })).rejects.toThrow(
      `Final image integrity mismatch at key ${s3Key}`,
    )
    await expect(readS3ObjectBytes(S3Buckets.images, s3Key)).resolves.toEqual(
      Buffer.from('different image'),
    )
  })

  it('deletes an upload source from staging without touching the final bucket', async () => {
    const stagedId = randomUUID()
    const staged = { Bucket: S3Buckets.imageUploads, Key: stagedId }
    const final = { Bucket: S3Buckets.images, Key: stagedId }
    await seed([staged, final])

    await deleteImageUploadSourceFromS3({
      id: stagedId,
      s3_key: 'ignored-for-staged',
      upload_staged_at: new Date(),
    })

    await expect(storedObjects([staged, final])).resolves.toEqual([final])
  })

  it('deletes a final object key from the images bucket without touching staging', async () => {
    const imageId = randomUUID()
    const staged = { Bucket: S3Buckets.imageUploads, Key: imageId }
    const finalObject = { Bucket: S3Buckets.images, Key: imageId }
    await seed([staged, finalObject])

    await deleteImageObjectFromS3(imageId)

    await expect(storedObjects([staged, finalObject])).resolves.toEqual([staged])
  })
})

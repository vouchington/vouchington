import { randomUUID } from 'node:crypto'
import { describe, it, expect, vi } from 'vitest'
import { S3Buckets, S3ImagesClient } from '@modules/aws'
import {
  listS3Keys,
  putS3Object,
  readS3ObjectText,
  s3ObjectExists,
  uniqueS3Prefix,
} from '@voucha/test-helpers/aws-emulator-s3'
import { copyImageToQuarantine, deleteImageRenders } from './s3.mts'

describe('copyImageToQuarantine', () => {
  it('copies image from images bucket to quarantine bucket', async () => {
    const s3Key = `${uniqueS3Prefix('quarantine')}image`
    await putS3Object({ Bucket: S3Buckets.images, Key: s3Key, Body: 'flagged image' })

    await copyImageToQuarantine({ s3_key: s3Key })

    await expect(readS3ObjectText(S3Buckets.quarantine, s3Key)).resolves.toBe('flagged image')
    await expect(readS3ObjectText(S3Buckets.images, s3Key)).resolves.toBe('flagged image')
  })

  it('rejects when the source image is not stored', async () => {
    const s3Key = `${uniqueS3Prefix('quarantine')}missing`

    await expect(copyImageToQuarantine({ s3_key: s3Key })).rejects.toMatchObject({
      name: 'NoSuchKey',
    })
    await expect(s3ObjectExists(S3Buckets.quarantine, s3Key)).resolves.toBe(false)
  })
})

describe('deleteImageRenders', () => {
  it('leaves other renders in place when the image has none', async () => {
    const s3Key = `${uniqueS3Prefix('renders')}image`
    const sibling = `${s3Key}x--100x100.webp`
    await putS3Object({ Bucket: S3Buckets.renders, Key: sibling, Body: 'sibling render' })

    await deleteImageRenders(s3Key)

    await expect(s3ObjectExists(S3Buckets.renders, sibling)).resolves.toBe(true)
  })

  it('deletes every render of the image', async () => {
    const prefix = uniqueS3Prefix('renders')
    const s3Key = `${prefix}image`
    const renders = [`${s3Key}--100x100.webp`, `${s3Key}--200x200.webp`]
    const sibling = `${prefix}other-${randomUUID()}--100x100.webp`
    await Promise.all(
      [...renders, sibling].map(Key => putS3Object({ Bucket: S3Buckets.renders, Key, Body: Key })),
    )

    await deleteImageRenders(s3Key)

    await expect(listS3Keys(S3Buckets.renders, prefix)).resolves.toEqual([sibling])
  })

  it('throws when DeleteObjects reports partial object errors', async () => {
    const prefix = uniqueS3Prefix('renders-partial')
    const s3Key = `${prefix}image`
    const renderKey = `${s3Key}--100x100.webp`
    await putS3Object({ Bucket: S3Buckets.renders, Key: renderKey, Body: 'render' })
    const realSend = S3ImagesClient.send.bind(S3ImagesClient)
    const sendSpy = vi
      .spyOn(S3ImagesClient, 'send')
      .mockImplementation(async (command: Parameters<typeof S3ImagesClient.send>[0]) => {
        if (command.constructor.name === 'DeleteObjectsCommand') {
          return { Errors: [{ Key: renderKey, Code: 'AccessDenied' }] } as never
        }
        return realSend(command)
      })
    try {
      await expect(deleteImageRenders(s3Key)).rejects.toThrow(
        `Failed to delete image renders for ${s3Key}: ${renderKey}: AccessDenied`,
      )
    } finally {
      sendSpy.mockRestore()
    }
  })
})

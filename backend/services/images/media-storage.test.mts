import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createTestS3Bucket,
  putS3Object,
  s3ObjectExists,
} from '@voucha/test-helpers/aws-emulator-s3'
import {
  purgeDerived,
  readMediaObject,
  removeMediaObject,
  retainMediaObject,
  signMediaPut,
} from './media-storage.mts'

describe('private media storage', () => {
  afterEach(() => vi.unstubAllEnvs())
  it('requires a private bucket even when image uploads are configured', async () => {
    vi.stubEnv('S3_BUCKET_PRIVATE_MEDIA', undefined)
    await expect(
      signMediaPut(randomUUID(), { content_type: 'audio/wav', content_length: 12 }),
    ).rejects.toThrow('Private media bucket')
  })
  it('signs the size, type, pending tag and create-only condition', async () => {
    vi.stubEnv('S3_BUCKET_PRIVATE_MEDIA', 'test-media')
    const signed = new URL(
      await signMediaPut(randomUUID(), { content_type: 'audio/wav', content_length: 12 }),
    )
    expect(signed.searchParams.get('X-Amz-SignedHeaders')?.split(';')).toEqual(
      expect.arrayContaining(['content-length', 'content-type', 'if-none-match', 'x-amz-tagging']),
    )
    expect(signed.searchParams.get('X-Amz-Expires')).toBe('900')
  })
  it('removes late writes only inside the deleted upload prefix', async () => {
    const Bucket = await createTestS3Bucket('media')
    vi.stubEnv('S3_BUCKET_PRIVATE_MEDIA', Bucket)
    const id = randomUUID()
    const other = `derived/${randomUUID()}/mobile.mp4`
    const Key = `derived/${id}/mobile-poster.jpg`
    await putS3Object({ Bucket, Key: other, Body: Buffer.from('keep') })
    await purgeDerived(id)
    await putS3Object({ Bucket, Key, Body: Buffer.from('late') })
    expect(await purgeDerived(id)).toBe(true)
    expect(await s3ObjectExists(Bucket, Key)).toBe(false)
    expect(await s3ObjectExists(Bucket, other)).toBe(true)
  })
  it('reads the private bytes, retains the object and deletes it idempotently', async () => {
    const Bucket = await createTestS3Bucket('media')
    vi.stubEnv('S3_BUCKET_PRIVATE_MEDIA', Bucket)
    const id = randomUUID()
    const Key = `uploads/${id}`
    const bytes = Buffer.from('RIFF0000WAVE')
    await putS3Object({ Bucket, Key, Body: bytes, Tagging: 'pending=true' })
    const { Body } = await readMediaObject(id)
    const chunks = []
    for await (const chunk of Body) chunks.push(chunk)
    expect(Buffer.concat(chunks)).toEqual(bytes)
    await retainMediaObject(id)
    expect(await s3ObjectExists(Bucket, Key)).toBe(true)
    await removeMediaObject(id)
    await removeMediaObject(id)
    expect(await s3ObjectExists(Bucket, Key)).toBe(false)
  })
})

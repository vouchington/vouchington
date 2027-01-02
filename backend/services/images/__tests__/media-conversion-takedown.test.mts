import { readFile } from 'node:fs/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTestUserDirect } from '@voucha/test-helpers'
import {
  createTestS3Bucket,
  putS3Object,
  s3ObjectExists,
} from '@voucha/test-helpers/aws-emulator-s3'
import { setTestUploadWithheld } from '@voucha/test-helpers/entities/media-uploads'
import { useFeatureFlags } from '@voucha/test-helpers/feature-flags'
import * as imageJobs from '@queues/content-analysis/enqueues/image-jobs'
import * as convert from '../media-convert.mts'
import { canDeliverMediaObject } from '../media-delivery.mts'
import {
  createMediaUpload,
  completeMediaUpload,
  deleteMediaUpload,
  getMediaUpload,
} from '../media-uploads.mts'
import { processMediaUpload } from '../process-media-upload.mts'

async function processingVideo() {
  const owner = await createTestUserDirect()
  const Bucket = await createTestS3Bucket('conversion')
  vi.stubEnv('S3_BUCKET_PRIVATE_MEDIA', Bucket)
  vi.spyOn(imageJobs, 'enqueueMediaUpload').mockResolvedValue(undefined)
  const submit = vi.spyOn(convert, 'submitConversion')
  const Body = await readFile(new URL('../fixtures/portrait.mp4', import.meta.url))
  const { id } = await createMediaUpload(owner.id, {
    content_type: 'video/mp4',
    content_length: Body.length,
  })
  const original = `uploads/${id}`
  const poster = `derived/${id}/mobile-poster.0000000.jpg`
  await putS3Object({ Bucket, Key: original, Body, Tagging: 'pending=true' })
  await completeMediaUpload(owner.id, id)
  return { id, owner, submit, Bucket, original, poster }
}

describe('private conversion under takedown', () => {
  useFeatureFlags('privateMediaUploads')
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })
  it('waits for restoration before claiming an upload', async () => {
    const { id, submit, original } = await processingVideo()
    await setTestUploadWithheld(id, true)
    await processMediaUpload(id)
    expect(submit).not.toHaveBeenCalled()
    expect(await canDeliverMediaObject(id, original)).toBe(false)
    await setTestUploadWithheld(id, false)
    await processMediaUpload(id)
    expect(submit).toHaveBeenCalledTimes(1)
    expect(await canDeliverMediaObject(id, original)).toBe(true)
  })
  it('skips submission after deletion', async () => {
    const { id, owner, submit } = await processingVideo()
    await deleteMediaUpload(owner.id, id)
    await processMediaUpload(id)
    expect(submit).not.toHaveBeenCalled()
  })
  it('preserves a takedown when the provider completes and deletes withheld outputs', async () => {
    const { id, owner, Bucket, original, poster } = await processingVideo()
    vi.spyOn(convert, 'conversionStatus').mockResolvedValueOnce('PROGRESSING')
    await processMediaUpload(id)
    await setTestUploadWithheld(id, true)
    await putS3Object({ Bucket, Key: poster, Body: Buffer.from('poster') })
    await processMediaUpload(id)
    await expect(getMediaUpload(owner.id, id)).rejects.toMatchObject({ status: 404 })
    expect(await canDeliverMediaObject(id, original)).toBe(false)
    expect(await canDeliverMediaObject(id, poster)).toBe(false)
    await deleteMediaUpload(owner.id, id)
    await processMediaUpload(id)
    expect(await s3ObjectExists(Bucket, poster)).toBe(false)
    expect(await s3ObjectExists(Bucket, original)).toBe(false)
  })
  it('purges files written after deletion when cancellation loses the race', async () => {
    const { id, owner, Bucket, poster } = await processingVideo()
    vi.spyOn(convert, 'conversionStatus').mockResolvedValueOnce('PROGRESSING')
    await processMediaUpload(id)
    await deleteMediaUpload(owner.id, id)
    const video = `derived/${id}/mobile-640.mp4`
    await Promise.all(
      [poster, video].map(Key => putS3Object({ Bucket, Key, Body: Buffer.from('late') })),
    )
    await processMediaUpload(id)
    expect(await canDeliverMediaObject(id, video)).toBe(false)
    expect(await s3ObjectExists(Bucket, poster)).toBe(false)
    expect(await s3ObjectExists(Bucket, video)).toBe(false)
  })
})

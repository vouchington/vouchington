import { MediaConvertClient } from '@aws-sdk/client-mediaconvert'
import { beginTransaction, write } from '@data-stores/psql'
import { waitForBlockedTestWriters } from '@voucha/test-helpers/postgres-lock-wait'
import * as storage from '../media-storage.mts'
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
    const read = vi.spyOn(storage, 'readMediaObject')
    await setTestUploadWithheld(id, true)
    await processMediaUpload(id)
    expect(read).not.toHaveBeenCalled()
    await processMediaUpload(id)
    expect(submit).not.toHaveBeenCalled()
    expect(await canDeliverMediaObject(id, original)).toBe(false)
    await setTestUploadWithheld(id, false)
    await processMediaUpload(id)
    expect(submit).toHaveBeenCalledTimes(1)
    expect(await canDeliverMediaObject(id, original)).toBe(true)
  })
  it('waits for an in-flight takedown and rechecks the placement', async () => {
    const { id, submit } = await processingVideo()
    await using holder = await beginTransaction()
    await holder(
      `/* withholdDuringClaim */ UPDATE media_placements SET copyright_withheld_at=now(),revision=revision+1 WHERE id=$1`,
      [id],
    )
    const work = processMediaUpload(id)
    try {
      await waitForBlockedTestWriters(holder, 'claimMediaConversion', 1)
    } finally {
      await holder.commit()
      await work
    }
    expect(submit).not.toHaveBeenCalled()
  })
  it('removes a failed upload after job history expires', async () => {
    const { id, owner, Bucket, original, poster } = await processingVideo()
    vi.spyOn(convert, 'conversionStatus').mockResolvedValueOnce('ERROR')
    await processMediaUpload(id)
    expect(await getMediaUpload(owner.id, id)).toMatchObject({ status: 'failed' })
    await deleteMediaUpload(owner.id, id)
    await write(`/* detachDeletedMedia */ UPDATE media_uploads SET user_id=NULL WHERE id=$1`, [id])
    for (const Key of [original, poster])
      await putS3Object({ Bucket, Key, Body: Buffer.from('late') })
    const sdk: { send(command: unknown): Promise<unknown> } = MediaConvertClient.prototype
    const send = vi
      .spyOn(sdk, 'send')
      .mockRejectedValue(Object.assign(new Error(), { name: 'NotFoundException' }))
    vi.stubEnv('ENVIRONMENT', 'staging')
    for (const name of ['TooManyRequestsException', 'TimeoutError', 'AccessDeniedException']) {
      const error = Object.assign(new Error(), { name })
      send.mockRejectedValueOnce(error)
      await expect(processMediaUpload(id)).rejects.toBe(error)
      expect(await s3ObjectExists(Bucket, poster)).toBe(true)
    }
    await processMediaUpload(id)
    expect(await s3ObjectExists(Bucket, original)).toBe(false)
    expect(await s3ObjectExists(Bucket, poster)).toBe(false)
    expect(
      (await write(`/* remainingUpload */ SELECT id FROM media_uploads WHERE id=$1`, [id]))
        .rowCount,
    ).toBe(0)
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
    await expect(completeMediaUpload(owner.id, id)).rejects.toMatchObject({ status: 404 })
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

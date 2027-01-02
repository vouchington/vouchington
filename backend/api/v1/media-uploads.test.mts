import { canDeliverMediaObject } from '@services/images/media-delivery'
import * as convert from '@services/images/media-convert'
import { readFile } from 'node:fs/promises'
import { deleteUserForTest } from '@voucha/test-helpers/services/users/delete-test-support'
import { processUserDeletionPhaseBatch } from '@services/users/delete-phases'
import { streamMediaUploads } from '@services/account-data-requests/stream'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { useFeatureFlags } from '@voucha/test-helpers/feature-flags'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { suspendUserForTest } from '@voucha/test-helpers/entities/suspend-user-for-test'
import { imagesWorkConfig } from '@services/images/work-limits'
import { featureFlagsConfig } from '@services/feature-flags/config'
import {
  ageMediaGrant,
  readMediaExpiry,
  setTestUploadWithheld,
} from '@voucha/test-helpers/entities/media-uploads'
import {
  processMediaUpload,
  recoverMediaUploads,
  recordConversion,
} from '@services/images/process-media-upload'
import { randomUUID } from 'node:crypto'

import * as mediaStorage from '@services/images/media-storage'
import * as imageJobs from '@queues/content-analysis/enqueues/image-jobs'

const submit = vi.spyOn(convert, 'submitConversion')
const state = vi.spyOn(convert, 'conversionStatus')
const purge = vi.spyOn(mediaStorage, 'purgeDerived').mockResolvedValue(true)
const storage = {
  readMediaObject: vi.spyOn(mediaStorage, 'readMediaObject'),
  removeMediaObject: vi
    .spyOn(mediaStorage, 'removeMediaObject')
    .mockResolvedValue({ $metadata: {} }),
}
vi.spyOn(mediaStorage, 'signMediaPut').mockResolvedValue('https://example.test/upload')
vi.spyOn(mediaStorage, 'retainMediaObject').mockResolvedValue({ $metadata: {} })
const enqueue = vi.spyOn(imageJobs, 'enqueueMediaUpload').mockResolvedValue(undefined)

const url = '/api/v1/media/upload-url'
const input = { content_length: 12, content_type: 'audio/wav' }
async function signedIn() {
  const user = await createTestUser()
  const request = createRequest()
  await request.authenticateAs(user)
  return { request, user }
}
async function start(grant = input) {
  const { request, user } = await signedIn()
  const { body } = await request.post(url).send(grant).expect(201)
  const id = body.upload.id
  return { request, user, id, path: `/api/v1/media/${id}` }
}
describe('media rollout', () => {
  it('defaults to closed', async () => {
    const { request } = await signedIn()
    await request.post(url).send(input).expect(404)
    await request.post(`/api/v1/media/${randomUUID()}/completions`).expect(404)
  })
})
describe('private uploads', () => {
  useFeatureFlags('privateMediaUploads')
  beforeEach(() => {
    vi.clearAllMocks()
  })
  it.each([
    ['audio/wav', 'silent.wav'],
    ['audio/mpeg', 'silent.mp3'],
    ['audio/mp4', 'silent.mp4'],
    ['video/mp4', 'portrait.mp4'],
    ['video/quicktime', 'portrait.mov'],
  ] as const)(
    'claims %s once (case %#) and returns no storage fields',
    async (content_type, signature) => {
      const bytes = await readFile(
        new URL(`../../services/images/fixtures/${signature}`, import.meta.url),
      )
      const { request, path, id } = await start({ content_type, content_length: bytes.length })
      await request.post(`${path}/completions`).expect(200)
      await request.post(`${path}/completions`).expect(200)
      expect(enqueue).toHaveBeenCalledTimes(1)
      expect(storage.readMediaObject).not.toHaveBeenCalled()
      storage.readMediaObject.mockResolvedValueOnce({
        Body: (async function* () {
          yield bytes.subarray(0, 3)
          yield bytes.subarray(3)
        })(),
      })
      await processMediaUpload(id)
      const { body } = await request.get(path).expect(200)
      expect(body).toEqual({ upload: { id, status: 'complete' } })
      const original = `uploads/${id}`
      const poster = `derived/${id}/poster.jpg`
      expect(await canDeliverMediaObject(id, original)).toBe(false)
      expect(await canDeliverMediaObject(id, poster)).toBe(false)
      expect(await canDeliverMediaObject(id, `derived/${id}0/poster.jpg`)).toBe(false)
      await setTestUploadWithheld(id, true)
      await request.post(`${path}/completions`).expect(404)
      await request.get(path).expect(404)
      expect(await canDeliverMediaObject(id, original)).toBe(false)
      expect(await canDeliverMediaObject(id, poster)).toBe(false)
      expect(await canDeliverMediaObject(id, `derived/${id}/later/audio.mp4`)).toBe(false)
      await setTestUploadWithheld(id, false)
      await request.get(path).expect(200)
      expect(await canDeliverMediaObject(id, poster)).toBe(false)
      await request.delete(path).expect(204)
      expect(await canDeliverMediaObject(id, poster)).toBe(false)
    },
  )
  it('reads the frame beyond a 128 KiB ID3 tag split across chunks', async () => {
    const mp3 = await readFile(
      new URL('../../services/images/fixtures/silent.mp3', import.meta.url),
    )
    const tag = Buffer.alloc(131082)
    tag.write('ID3')
    tag[3] = 4
    tag[7] = 8
    tag.write('APIC', 10)
    tag[15] = 7
    tag[16] = 127
    tag[17] = 118
    tag.write('image/jpeg', 21)
    tag[32] = 3
    tag.set([255, 216, 255, 224], 34)
    const frame = mp3.indexOf(Buffer.from([255, 251]))
    expect(frame).toBeGreaterThan(0)
    const { request, path, id } = await start({
      content_type: 'audio/mpeg',
      content_length: tag.length + mp3.length - frame,
    })
    await request.post(`${path}/completions`).expect(200)
    storage.readMediaObject.mockResolvedValueOnce({
      Body: (async function* () {
        yield tag.subarray(0, 7)
        yield tag.subarray(7)
        yield mp3.subarray(frame, frame + 1)
        yield mp3.subarray(frame + 1)
      })(),
    })
    await processMediaUpload(id)
    expect((await request.get(path).expect(200)).body.upload.status).toBe('complete')
  })
  async function runningConversion() {
    const bytes = await readFile(
      new URL('../../services/images/fixtures/silent.mp4', import.meta.url),
    )
    const { request, path, id } = await start({
      content_type: 'audio/mp4',
      content_length: bytes.length,
    })
    await request.post(`${path}/completions`).expect(200)
    storage.readMediaObject.mockResolvedValueOnce({
      Body: (async function* () {
        yield bytes
      })(),
    })
    state.mockResolvedValueOnce('PROGRESSING')
    await processMediaUpload(id)
    expect(await recordConversion(id, 'wrong-job')).toBe(false)
    return { id, path, request }
  }
  it.each([
    ['ERROR', 'failed'],
    ['COMPLETE', 'complete'],
  ] as const)('reconciles %s after replay', async (terminal, status) => {
    const { id, path, request } = await runningConversion()
    state.mockResolvedValueOnce(terminal)
    await processMediaUpload(id)
    expect(submit).toHaveBeenCalledTimes(1)
    expect((await request.get(path).expect(200)).body.upload.status).toBe(status)
    expect(purge).toHaveBeenCalledTimes(terminal === 'ERROR' ? 1 : 0)
    expect(await recordConversion(id, 'wrong-job')).toBe(false)
  })
  it('defers final cleanup until cancellation has settled', async () => {
    const { id, path, request } = await runningConversion()
    await request.delete(path).expect(204)
    state.mockResolvedValueOnce('PROGRESSING')
    await processMediaUpload(id)
    expect(state).toHaveBeenLastCalledWith(`local-${id}`, true)
    expect(purge).not.toHaveBeenCalled()
    state.mockResolvedValueOnce('CANCELED')
    await processMediaUpload(id)
    await request.get(path).expect(404)
    expect(purge).toHaveBeenCalledWith(id)
  })
  it('hides uploads from other people', async () => {
    const { path } = await start()
    const { request } = await signedIn()
    await request.get(path).expect(404)
    await request.post(`${path}/completions`).expect(404)
    await request.delete(path).expect(404)
  })
  it('blocks a suspended uploader', async () => {
    const { request, user, path } = await start()
    await suspendUserForTest(user.id)
    await request.post(url).send(input).expect(403)
    await request.post(`${path}/completions`).expect(403)
    await request.delete(path).expect(403)
  })
  it('rejects unsupported types and excessive sizes', async () => {
    const { request } = await signedIn()
    await request
      .post(url)
      .send({ ...input, content_type: 'image/jpeg' })
      .expect(400)
    await request
      .post(url)
      .send({ ...input, content_length: 1073741825 })
      .expect(400)
  })
  it('counts deleted grants against quota', async () => {
    const restore = overrideDynamicConfigFieldsForTest(imagesWorkConfig, { media_daily_cap: 1 })
    try {
      const { request, path } = await start()
      await request.delete(path).expect(204)
      await request.post(url).send(input).expect(429)
    } finally {
      restore()
    }
  })
  it('rejects mismatched bytes', async () => {
    const { request, path, id } = await start()
    await request.post(`${path}/completions`).expect(200)
    storage.readMediaObject.mockResolvedValueOnce({
      Body: (async function* () {
        yield Buffer.alloc(12)
      })(),
    })
    await processMediaUpload(id)
    expect((await request.get(path).expect(200)).body.upload.status).toBe('failed')
  })
  it('preserves read and delete during rollback and fences processing', async () => {
    const { request, path, id } = await start()
    await request.post(`${path}/completions`).expect(200)
    const restore = overrideDynamicConfigFieldsForTest(featureFlagsConfig, {
      privateMediaUploads: false,
    })
    try {
      await request.get(path).expect(200)
      await processMediaUpload(id)
      expect(storage.readMediaObject).not.toHaveBeenCalled()
      await request.delete(path).expect(204)
      await processMediaUpload(id)
      await request.get(path).expect(404)
      expect(storage.removeMediaObject).toHaveBeenCalledWith(id)
    } finally {
      restore()
    }
  })
  it('exports metadata and erases a claimed upload during account deletion', async () => {
    const { user, id, request, path } = await start()
    await request.post(`${path}/completions`).expect(200)
    expect(await exportedMedia(user.id)).toEqual([
      expect.objectContaining({ id, status: 'processing' }),
    ])
    const deletion = await deleteUserForTest(user, user)
    await processUserDeletionPhaseBatch({
      requestId: deletion.requestId,
      userId: user.id,
      processingAttemptId: deletion.processingAttemptId,
      phase: 'account-data',
      batchSize: 1,
    })
    await processMediaUpload(id)
    expect(storage.removeMediaObject).toHaveBeenCalledWith(id)
    expect(await exportedMedia(user.id)).toEqual([])
  })
  it('recovers abandoned grants and expires failures outside the rolling quota', async () => {
    const restore = overrideDynamicConfigFieldsForTest(imagesWorkConfig, { media_daily_cap: 1 })
    try {
      const { request, id } = await start()
      const failed = await ageMediaGrant(id)
      await recoverMediaUploads()
      expect(enqueue).toHaveBeenCalledWith(failed)
      await processMediaUpload(failed)
      const response = await request.get(`/api/v1/media/${failed}`).expect(200)
      expect(response.body.upload.status).toBe('failed')
      await processMediaUpload(failed)
      await request.post(url).send(input).expect(429)
      expect(await readMediaExpiry(failed)).toBe(true)
      const expired = await ageMediaGrant(failed, 25)
      await recoverMediaUploads()
      expect(enqueue).toHaveBeenCalledWith(expired)
      await processMediaUpload(expired)
      await processMediaUpload(expired)
      expect(await readMediaExpiry(expired)).toBeUndefined()
    } finally {
      restore()
    }
  })
})

async function exportedMedia(userId: string) {
  const rows = []
  for await (const row of streamMediaUploads(userId)) rows.push(row)
  return rows
}

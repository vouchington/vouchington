import { canDeliverMediaObject } from '@services/images/media-delivery'
import { write } from '@data-stores/psql'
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
import { processMediaUpload, recoverMediaUploads } from '@services/images/process-media-upload'
import { ageMediaGrant } from '@voucha/test-helpers/entities/media-uploads'
import { randomUUID } from 'node:crypto'

import * as mediaStorage from '@services/images/media-storage'
import * as imageJobs from '@queues/content-analysis/enqueues/image-jobs'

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
    ['audio/wav', 'RIFF0000WAVE'],
    ['audio/mpeg', 'ID3\x04\x00\x00\x00\x00\x00\x00\xff\xfb\x90\x64'.padEnd(427, '\x00')],
    ['audio/mpeg', '\xff\xfb\x90\x64'.padEnd(417, '\x00')],
    ['audio/mp4', '\x00\x00\x00\x10ftypM4A 0000'],
    ['video/mp4', '\x00\x00\x00\x10ftypisom0000'],
    ['video/quicktime', '\x00\x00\x00\x10ftypqt  0000'],
  ] as const)(
    'claims %s once (case %#) and returns no storage fields',
    async (content_type, signature) => {
      const bytes = Buffer.from(signature, 'latin1')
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
      expect(await canDeliverMediaObject(id, original)).toBe(true)
      expect(await canDeliverMediaObject(id, poster)).toBe(true)
      expect(await canDeliverMediaObject(id, `derived/${id}0/poster.jpg`)).toBe(false)
      await write(
        `/* withholdTestUpload */ UPDATE media_placements
         SET copyright_withheld_at = now(), revision = revision + 1 WHERE id = $1`,
        [id],
      )
      expect(await canDeliverMediaObject(id, original)).toBe(false)
      expect(await canDeliverMediaObject(id, poster)).toBe(false)
      expect(await canDeliverMediaObject(id, `derived/${id}/later/audio.mp4`)).toBe(false)
      await write(
        `/* restoreTestUpload */ UPDATE media_placements
         SET copyright_withheld_at = NULL, revision = revision + 1 WHERE id = $1`,
        [id],
      )
      expect(await canDeliverMediaObject(id, poster)).toBe(true)
      await request.delete(path).expect(204)
      expect(await canDeliverMediaObject(id, poster)).toBe(false)
    },
  )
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
      storage.readMediaObject.mockImplementationOnce(async () => {
        await request.delete(path).expect(204)
        return {
          Body: (async function* () {
            yield Buffer.from('RIFF0000WAVE')
          })(),
        }
      })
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
  it('recovers abandoned grants', async () => {
    const { request, path, id } = await start()
    const old = await ageMediaGrant(id)
    await recoverMediaUploads()
    expect(enqueue).toHaveBeenCalledWith(old)
    await processMediaUpload(old)
    expect((await request.get(path.replace(id, old)).expect(200)).body.upload.status).toBe('failed')
  })
})

async function exportedMedia(userId: string) {
  const rows = []
  for await (const row of streamMediaUploads(userId)) rows.push(row)
  return rows
}

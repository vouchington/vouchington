import { randomBytes } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createTestUser,
  backdateImageUploadStagedAt,
  setTestImageHashWhileProcessing,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  rejectPostgresWriteForTest,
  runBeforePostgresStatementForTest,
} from '@voucha/test-helpers/injected-failures'
import {
  insertOwnedUploadCleanupCluster,
  makeOwnedUploadCleanupSweep,
} from '@voucha/test-helpers/image-upload-cleanup'
import { seedOwnedUploadCleanupStorage } from '@voucha/test-helpers/image-upload-cleanup-storage'
import type { AbandonedUploadSweep } from '@queues/content-analysis/types'
import { cleanupAbandonedUploads } from '../cleanup-abandoned-uploads.mts'
import { reopenTerminalStorageCleanup } from '../complete-upload-state.mts'
import { getImageByIdFromPrimary } from '../get.mts'
import * as uploadStorage from '../s3-upload-lifecycle.mts'
import { imagesWorkConfig } from '../work-limits.mts'

const HOUR = 60 * 60 * 1000

describe('upload cleanup effect checkpoints', () => {
  afterEach(() => vi.restoreAllMocks())

  it('advances past known storage failure and retries that dirty source in a fresh sweep', async context => {
    const user = await createTestUser()
    const now = new Date()
    const stagedAt = new Date(now.getTime() - 25 * HOUR)
    const ids = await insertOwnedUploadCleanupCluster(user.id, 2, stagedAt)
    const [first, later] = ids
    if (!first || !later) throw new Error('Missing owned staged sources')
    await Promise.all(ids.map(id => backdateImageUploadStagedAt(id, stagedAt, 'complete')))
    const sweep = await makeOwnedUploadCleanupSweep(ids, now)
    sweep.windows.recovery.done = true
    sweep.windows.abandonment.done = true
    const storage = await seedOwnedUploadCleanupStorage(ids)
    context.onTestFinished(
      overrideDynamicConfigFieldsForTest(imagesWorkConfig, { cleanup_batch_size: 1 }),
    )
    const saved: AbandonedUploadSweep[] = []
    // The one-row page holds only `first`; its staged-source deletion meets a missing bucket.
    const restoreUploads = storage.failBucket('imageUploads')
    expect(
      await cleanupAbandonedUploads(sweep, async next => {
        saved.push(next)
      }),
    ).toMatchObject({
      stagedSourcesDeleted: 0,
      hasMore: true,
    })
    restoreUploads()
    await expect(storage.deleted()).resolves.toEqual([])
    const next = saved[0]
    if (!next) throw new Error('Known provider failure did not advance the page')
    expect(next.windows.staged).toMatchObject({ after: { id: first }, done: false })
    expect((await getImageByIdFromPrimary(first))?.upload_source_deleted_at).toBeNull()
    expect(await cleanupAbandonedUploads(next, async () => {})).toMatchObject({
      stagedSourcesDeleted: 1,
      hasMore: false,
    })
    expect((await getImageByIdFromPrimary(later))?.upload_source_deleted_at).toBeInstanceOf(Date)
    await expect(storage.deleted()).resolves.toEqual([
      { Bucket: storage.buckets.imageUploads, Key: later },
    ])
    const fresh = await makeOwnedUploadCleanupSweep(ids, now)
    fresh.windows.recovery.done = true
    fresh.windows.abandonment.done = true
    expect(await cleanupAbandonedUploads(fresh, async () => {})).toMatchObject({
      stagedSourcesDeleted: 1,
      hasMore: false,
    })
    expect((await getImageByIdFromPrimary(first))?.upload_source_deleted_at).toBeInstanceOf(Date)
    await expect(storage.deleted()).resolves.toEqual(
      [first, later].map(Key => ({ Bucket: storage.buckets.imageUploads, Key })),
    )
  })

  it('acknowledges only successful deletions in a mixed staged page', async () => {
    const user = await createTestUser()
    const now = new Date()
    const stagedAt = new Date(now.getTime() - 25 * HOUR)
    const ids = await insertOwnedUploadCleanupCluster(user.id, 2, stagedAt)
    const [completed, abandoned] = ids
    if (!completed || !abandoned) throw new Error('Missing mixed cleanup fixtures')
    await backdateImageUploadStagedAt(completed, stagedAt, 'complete')
    const abandonedKey = await setTestImageHashWhileProcessing(abandoned, randomBytes(32))
    const storage = await seedOwnedUploadCleanupStorage([...ids, abandonedKey])
    const initial = await makeOwnedUploadCleanupSweep(ids, now)
    initial.windows.staged.done = true
    const restore = storage.failBucket('images')
    try {
      expect((await cleanupAbandonedUploads(initial, async () => {})).cleaned).toBe(1)
      const sweep = await makeOwnedUploadCleanupSweep(ids, now)
      expect((await cleanupAbandonedUploads(sweep, async () => {})).stagedSourcesDeleted).toBe(2)
      expect((await getImageByIdFromPrimary(completed))?.upload_source_deleted_at).toBeInstanceOf(
        Date,
      )
      // Abandoned row is acknowledged once retired; the retiredStorage sweep retries the S3 delete.
      expect(
        (await getImageByIdFromPrimary(abandoned, true))?.upload_source_deleted_at,
      ).toBeInstanceOf(Date)
    } finally {
      restore()
    }
  })

  it('retries a first-chunk image reopened by a late promotion during the second chunk', async () => {
    const user = await createTestUser()
    const now = new Date()
    const ids = await insertOwnedUploadCleanupCluster(
      user.id,
      5,
      new Date(now.getTime() - 25 * HOUR),
    )
    const storage = await seedOwnedUploadCleanupStorage(ids)
    const sweep = await makeOwnedUploadCleanupSweep(ids, now)
    const restoreUploads = storage.failBucket('imageUploads')
    try {
      expect((await cleanupAbandonedUploads(sweep, async () => {})).cleaned).toBe(5)
    } finally {
      restoreUploads()
    }

    // The read has no guaranteed order. Reopen the first actual deletion when the next chunk starts.
    const deleteSource = uploadStorage.deleteImageUploadSourceFromS3
    const started: string[] = []
    const deletion = vi
      .spyOn(uploadStorage, 'deleteImageUploadSourceFromS3')
      .mockImplementation(async image => {
        started.push(image.id)
        if (started.length === 5) {
          const first = started[0]
          if (!first) throw new Error('Missing first deletion')
          await reopenTerminalStorageCleanup(first)
        }
        return deleteSource(image)
      })
    expect((await cleanupAbandonedUploads(sweep, async () => {})).stagedSourcesDeleted).toBe(4)
    deletion.mockRestore()
    const reopened = started[0]
    if (!reopened) throw new Error('Missing late promotion fixture')
    expect((await getImageByIdFromPrimary(reopened, true))?.upload_source_deleted_at).toBeNull()
    const sources = ids.map(Key => ({ Bucket: storage.buckets.imageUploads, Key }))
    await expect(storage.deleted()).resolves.toEqual(sources)
    expect((await cleanupAbandonedUploads(sweep, async () => {})).stagedSourcesDeleted).toBe(1)
    await expect(storage.deleted()).resolves.toEqual([
      ...sources,
      { Bucket: storage.buckets.images, Key: reopened },
    ])
  })

  it('replays an unsaved staged page without repeating its acknowledged provider deletion', async () => {
    const user = await createTestUser()
    const now = new Date()
    const stagedAt = new Date(now.getTime() - 25 * HOUR)
    const ids = await insertOwnedUploadCleanupCluster(user.id, 1, stagedAt)
    const id = ids[0]
    if (!id) throw new Error('Missing owned checkpoint fixture')
    await backdateImageUploadStagedAt(id, stagedAt, 'complete')
    const sweep = await makeOwnedUploadCleanupSweep(ids, now)
    sweep.windows.recovery.done = true
    sweep.windows.abandonment.done = true
    const storage = await seedOwnedUploadCleanupStorage(ids)
    await expect(
      cleanupAbandonedUploads(sweep, async () => {
        throw new Error('owned checkpoint failure')
      }),
    ).rejects.toThrow('owned checkpoint failure')
    expect((await getImageByIdFromPrimary(id))?.upload_source_deleted_at).toBeInstanceOf(Date)
    await expect(storage.deleted()).resolves.toEqual([
      { Bucket: storage.buckets.imageUploads, Key: id },
    ])
    // Store the source again: a replay that repeated the acknowledged deletion would remove it.
    await storage.restock()
    expect(await cleanupAbandonedUploads(sweep, async () => {})).toMatchObject({
      stagedSourcesDeleted: 0,
      hasMore: false,
    })
    await expect(storage.deleted()).resolves.toEqual([])
  })

  it.each(['staged', 'abandonment'] as const)(
    'does not checkpoint %s when its actual SQL acknowledgement rejects',
    async phase => {
      const user = await createTestUser()
      const now = new Date()
      const stagedAt = new Date(now.getTime() - 25 * HOUR)
      const ids = await insertOwnedUploadCleanupCluster(user.id, 1, stagedAt)
      const id = ids[0]
      if (!id) throw new Error('Missing owned acknowledgement fixture')
      if (phase === 'staged') await backdateImageUploadStagedAt(id, stagedAt, 'complete')
      const sweep = await makeOwnedUploadCleanupSweep(ids, now)
      for (const name of ['staged', 'recovery', 'abandonment'] as const)
        sweep.windows[name].done = name !== phase
      const storage = await seedOwnedUploadCleanupStorage(ids)
      const saved: AbandonedUploadSweep[] = []
      const message = `owned ${phase} acknowledgement failure`
      const restore =
        phase === 'staged'
          ? rejectPostgresWriteForTest('/* cleanupStagedUploadSource:mark */', new Error(message))
          : runBeforePostgresStatementForTest(
              '/* markImageUploadSourcesDeleted:update */',
              async () => {
                throw new Error(message)
              },
            )
      const failure = await cleanupAbandonedUploads(sweep, async next => {
        saved.push(next)
      })
        .then(() => null)
        .catch((err: unknown) => err as Error)
      restore()
      expect(failure).toMatchObject({ message })
      expect(saved).toEqual([])
      await expect(storage.deleted()).resolves.toEqual([
        { Bucket: storage.buckets.imageUploads, Key: id },
      ])
      expect((await getImageByIdFromPrimary(id, true))?.upload_source_deleted_at).toBeNull()
      // The saved page remains replayable after an uncertain acknowledgement.
      expect(
        await cleanupAbandonedUploads(sweep, async next => {
          saved.push(next)
        }),
      ).toMatchObject({
        hasMore: false,
      })
      expect(saved).toHaveLength(1)
      if (phase === 'abandonment') {
        // The committed soft delete routes unfinished storage into the next sweep's staged phase.
        const fresh = await makeOwnedUploadCleanupSweep(ids, now)
        await cleanupAbandonedUploads(fresh, async () => {})
      }
      expect((await getImageByIdFromPrimary(id, true))?.upload_source_deleted_at).toBeInstanceOf(
        Date,
      )
    },
  )
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createTestUser,
  backdateImageUploadStagedAt,
  setImageHashAndProcessing,
} from '@voucha/test-helpers'
import {
  insertOwnedUploadCleanupCluster,
  makeOwnedUploadCleanupSweep,
  promoteTestUploadInTransaction,
} from '@voucha/test-helpers/image-upload-cleanup'
import { seedOwnedUploadCleanupStorage } from '@voucha/test-helpers/image-upload-cleanup-storage'
import { runBeforePostgresStatementForTest } from '@voucha/test-helpers/injected-failures'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import type { AbandonedUploadSweep } from '@queues/content-analysis/types'
import { randomBytes } from 'node:crypto'
import { cleanupAbandonedUploads } from '../cleanup-abandoned-uploads.mts'
import { initializeAbandonedUploadSweep } from '../cleanup-upload-sweep.mts'
import { imagesWorkConfig } from '../work-limits.mts'
import { getImageById } from '../get.mts'

const HOUR = 60 * 60 * 1000

describe('abandoned upload cursor windows', () => {
  afterEach(() => vi.restoreAllMocks())

  it('captures production root windows without mutating images or calling storage', async () => {
    const user = await createTestUser()
    const now = new Date()
    const ids = await insertOwnedUploadCleanupCluster(
      user.id,
      3,
      new Date(now.getTime() - 25 * HOUR),
    )
    const [completed, recovery, pending] = ids
    if (!completed || !recovery || !pending) throw new Error('Missing root capture fixtures')
    await backdateImageUploadStagedAt(completed, new Date(now.getTime() - 25 * HOUR), 'complete')
    await setImageHashAndProcessing(recovery, randomBytes(32))
    const before = await Promise.all(ids.map(id => getImageById(id, true)))
    const [completedBefore, recoveryBefore, pendingBefore] = before
    if (!completedBefore || !recoveryBefore || !pendingBefore)
      throw new Error('Owned root capture fixtures disappeared')
    expect(completedBefore.upload_source_deleted_at).toBeNull()
    expect(completedBefore.upload_completed_at).toBeInstanceOf(Date)
    expect(recoveryBefore.deleted_at).toBeNull()
    expect(recoveryBefore.upload_completed_at).toBeNull()
    expect(recoveryBefore.upload_failed_at).toBeNull()
    expect(recoveryBefore.s3_key).toBe(recovery)
    expect(recoveryBefore.upload_promoted_at).toBeInstanceOf(Date)
    expect(recoveryBefore.upload_started_at).toBeInstanceOf(Date)
    expect(pendingBefore.deleted_at).toBeNull()
    expect(pendingBefore.upload_completed_at).toBeNull()
    expect(pendingBefore.upload_failed_at).toBeNull()
    expect(pendingBefore.upload_started_at).toBeNull()
    expect(pendingBefore.sha_256).toBeNull()
    const [stagedOwned, recoveryOwned, abandonmentOwned] = await Promise.all([
      makeOwnedUploadCleanupSweep([completed], now),
      makeOwnedUploadCleanupSweep([recovery], now),
      makeOwnedUploadCleanupSweep([pending], now),
    ])
    const ownedKeys = {
      staged: stagedOwned.windows.staged.upper,
      recovery: recoveryOwned.windows.recovery.upper,
      abandonment: abandonmentOwned.windows.abandonment.upper,
    }
    const storage = await seedOwnedUploadCleanupStorage(ids)
    const sweep = await initializeAbandonedUploadSweep()
    expect(Date.parse(sweep.recoveryCutoff) - Date.parse(sweep.abandonmentCutoff)).toBe(23 * HOUR)
    for (const phase of ['staged', 'recovery', 'abandonment'] as const) {
      const window = sweep.windows[phase]
      expect(window.done).toBe(false)
      expect(window.upper).not.toBeNull()
      if (!window.upper) throw new Error(`Root capture lost eligible ${phase} fixture`)
      const cutoff = phase === 'abandonment' ? sweep.abandonmentCutoff : sweep.recoveryCutoff
      expect(Date.parse(window.upper.stagedAt)).toBeLessThan(Date.parse(cutoff))
      const ownedKey = ownedKeys[phase]
      if (!ownedKey) throw new Error(`Missing owned ${phase} tuple`)
      expect(
        `${window.upper.stagedAt}|${window.upper.id}` >= `${ownedKey.stagedAt}|${ownedKey.id}`,
      ).toBe(true)
    }
    expect(await Promise.all(ids.map(id => getImageById(id, true)))).toEqual(before)
    await expect(storage.deleted()).resolves.toEqual([])
  })

  it('persists applied progress after storage effects and leaves the B+1 witness for continuation', async () => {
    await imagesWorkConfig.waitForInitialization()
    const user = await createTestUser()
    const now = new Date()
    const ids = await insertOwnedUploadCleanupCluster(
      user.id,
      3,
      new Date(now.getTime() - 25 * HOUR),
    )
    const [first, witness, outside] = ids
    if (!first || !witness || !outside) throw new Error('Missing bounded page fixtures')
    const sweep = await makeOwnedUploadCleanupSweep(ids.slice(0, 2), now)
    sweep.windows.staged.done = true
    sweep.windows.recovery.done = true
    const started = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    const saved: AbandonedUploadSweep[] = []
    const storage = await seedOwnedUploadCleanupStorage(ids.slice(0, 2))
    // Hold the pass at its acknowledgement, after the first page's storage deletion completed.
    const restoreHold = runBeforePostgresStatementForTest(
      '/* markImageUploadSourcesDeleted:update */',
      async () => {
        started.resolve()
        await release.promise
      },
    )
    const restoreConfig = overrideDynamicConfigFieldsForTest(imagesWorkConfig, {
      cleanup_batch_size: 1,
    })
    try {
      const pass = cleanupAbandonedUploads(sweep, async state => {
        saved.push(state)
      })
      void pass.catch(() => {})
      try {
        await started.promise
        expect(saved).toEqual([])
        await expect(storage.deleted()).resolves.toEqual([
          { Bucket: storage.buckets.imageUploads, Key: first },
        ])
        expect(await getImageById(witness)).not.toBeNull()
        expect(await getImageById(outside)).not.toBeNull()
      } finally {
        release.resolve()
      }
      expect(await pass).toMatchObject({ cleaned: 1, hasMore: true })
      expect(saved).toHaveLength(1)
      const resumed = saved[0]
      if (!resumed) throw new Error('Bounded cleanup did not save progress')
      expect(resumed.windows.abandonment.after?.id).toBe(first)
      expect(resumed.windows.abandonment.done).toBe(false)
      await expect(storage.deleted()).resolves.toEqual([
        { Bucket: storage.buckets.imageUploads, Key: first },
      ])
      const second = await cleanupAbandonedUploads(resumed, async state => {
        saved.push(state)
      })
      expect(second).toMatchObject({ cleaned: 1, hasMore: false })
      expect(saved.at(-1)?.windows.abandonment.after?.id).toBe(witness)
      expect(await getImageById(witness)).toBeNull()
      expect(await getImageById(outside)).not.toBeNull()
      await expect(storage.deleted()).resolves.toEqual([
        { Bucket: storage.buckets.imageUploads, Key: first },
        { Bucket: storage.buckets.imageUploads, Key: witness },
      ])
    } finally {
      release.resolve()
      restoreHold()
      restoreConfig()
    }
  })

  it('preserves an upload promoted after the abandonment page was read', async () => {
    const user = await createTestUser()
    const now = new Date()
    const [imageId] = await insertOwnedUploadCleanupCluster(
      user.id,
      1,
      new Date(now.getTime() - 25 * HOUR),
    )
    if (!imageId) throw new Error('Missing owned staged image')
    const sweep = await makeOwnedUploadCleanupSweep([imageId], now)
    sweep.windows.staged.done = true
    sweep.windows.recovery.done = true
    const storage = await seedOwnedUploadCleanupStorage([imageId])
    const sha256 = randomBytes(32)
    const restorePromotion = runBeforePostgresStatementForTest(
      '/* cleanupAbandonedUploads:abandonment */',
      query => promoteTestUploadInTransaction(query, imageId, sha256),
    )
    try {
      await expect(cleanupAbandonedUploads(sweep, async () => {})).resolves.toMatchObject({
        cleaned: 0,
        hasMore: false,
      })
      await expect(getImageById(imageId, true)).resolves.toMatchObject({
        deleted_at: null,
        sha_256: sha256,
        s3_key: imageId,
        upload_promoted_at: expect.any(Date),
      })
      await expect(storage.deleted()).resolves.toEqual([])
    } finally {
      restorePromotion()
    }
  })

  it('leaves a later committed eligible upload beyond its physical fence for the next sweep', async () => {
    const user = await createTestUser()
    const now = new Date()
    const stagedAt = new Date(now.getTime() - 25 * HOUR)
    const initial = await insertOwnedUploadCleanupCluster(user.id, 1, stagedAt)
    const sweep = await makeOwnedUploadCleanupSweep(initial, now)
    sweep.windows.staged.done = true
    sweep.windows.recovery.done = true
    const late = await insertOwnedUploadCleanupCluster(user.id, 1, new Date(stagedAt.getTime() + 1))
    const storage = await seedOwnedUploadCleanupStorage([...initial, ...late])
    expect(await cleanupAbandonedUploads(sweep, async () => {})).toMatchObject({
      cleaned: 1,
      hasMore: false,
    })
    expect(await getImageById(initial[0]!)).toBeNull()
    expect(await getImageById(late[0]!)).not.toBeNull()
    await expect(storage.deleted()).resolves.toEqual(
      initial.map(Key => ({ Bucket: storage.buckets.imageUploads, Key })),
    )
    const nextSweep = await makeOwnedUploadCleanupSweep(late, now)
    expect(await cleanupAbandonedUploads(nextSweep, async () => {})).toMatchObject({
      cleaned: 1,
      hasMore: false,
    })
    expect(await getImageById(late[0]!)).toBeNull()
    await expect(storage.deleted()).resolves.toEqual(
      [...initial, ...late].map(Key => ({ Bucket: storage.buckets.imageUploads, Key })),
    )
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { beginTransaction, getImageModerationState, markImageDeleted } from '@voucha/test-helpers'
import {
  captureImageDeletionTransactions,
  createImageDeletionFixture,
} from '@voucha/test-helpers/image-deletion'
import { seedOwnedUploadCleanupStorage } from '@voucha/test-helpers/image-upload-cleanup-storage'
import { rejectQuery } from '@voucha/test-helpers/injected-failures'
import { createTestPostDeliveryFixture } from '@voucha/test-helpers/media-delivery-post'
import { sentryCaptureExceptionMock } from '@voucha/test-helpers/vitest.setup.sentry-mock'
import * as mediaDeliverySafety from '@services/media-delivery-safety'
import { deletePendingImage } from '../complete-upload-digest.mts'
import { deleteImageById, processImageDeletionPage } from '../delete.mts'
import { admitDeletionEffect } from '../delete-page-acknowledge.mts'
import { getImageByIdFromPrimary } from '../get.mts'

describe('image deletion delivery recovery', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it('deletes an image without publishing an edge denial', async () => {
    const fixture = await createTestPostDeliveryFixture()
    const before = await getImageModerationState(fixture.imageId)

    await deleteImageById(fixture.imageId)

    await expect(getImageModerationState(fixture.imageId)).resolves.not.toEqual(before)
    expect(fixture.edge.put).not.toHaveBeenCalled()
    expect(fixture.edge.invalidatePath).not.toHaveBeenCalled()
  })

  it('repairs delivery state and rethrows when the deletion fence transaction fails', async () => {
    const fixture = await createTestPostDeliveryFixture()
    const repairSpy = vi
      .spyOn(mediaDeliverySafety, 'repairFailedImageDeliveryMutation')
      .mockResolvedValue(undefined)

    await expect(
      deleteImageById(fixture.imageId, {
        beginTransaction: async (...args) =>
          rejectQuery(
            await beginTransaction(...args),
            statement => statement.includes('/* deleteImageById:fence */'),
            'injected fence failure',
          ),
      }),
    ).rejects.toThrow('injected fence failure')

    expect(repairSpy).toHaveBeenCalledWith({ imageIds: [fixture.imageId] })
  })

  it('rethrows admission errors by default and reports them when reportFailure is set', async () => {
    const admissionError = new Error('queue admission unavailable')

    await expect(admitDeletionEffect(() => Promise.reject(admissionError), undefined)).rejects.toBe(
      admissionError,
    )

    await expect(admitDeletionEffect(() => Promise.reject(admissionError), true)).resolves.toBe(
      false,
    )
    expect(sentryCaptureExceptionMock).toHaveBeenCalledWith(admissionError, {})
  })

  it('cleans up storage when a concurrent deletion page completes while waiting on the row lock', async () => {
    const fixture = await createImageDeletionFixture(0)
    await markImageDeleted(fixture.imageId)
    const image = await getImageByIdFromPrimary(fixture.imageId, true)
    const storage = await seedOwnedUploadCleanupStorage([image!.id, image!.s3_key])

    const call1HoldingLock = Promise.withResolvers<void>()
    const releaseCall1 = Promise.withResolvers<void>()
    const releaseCall1Cleanup = Promise.withResolvers<void>()
    const call2EnteredLock = Promise.withResolvers<void>()
    const call1Capture = captureImageDeletionTransactions()
    const call2Capture = captureImageDeletionTransactions()
    const call1Begin: typeof call1Capture.beginTransaction = async (...args) => {
      const tx = await call1Capture.beginTransaction(...args)
      let completedInTx = false
      return new Proxy(tx, {
        get(target, property, receiver) {
          if (property === 'commit') {
            return async () => {
              await target.commit()
              if (completedInTx) await releaseCall1Cleanup.promise
            }
          }
          return Reflect.get(target, property, receiver)
        },
        async apply(target, thisArg, argumentsList: Parameters<typeof tx>) {
          const [input] = argumentsList
          const text = typeof input === 'string' ? input : input.text
          if (text.includes('/* processImageDeletionPage:complete */')) {
            completedInTx = true
            call1HoldingLock.resolve()
            await releaseCall1.promise
          }
          return Reflect.apply(target, thisArg, argumentsList)
        },
      })
    }
    const call2Begin: typeof call2Capture.beginTransaction = async (...args) => {
      const tx = await call2Capture.beginTransaction(...args)
      return new Proxy(tx, {
        async apply(target, thisArg, argumentsList: Parameters<typeof tx>) {
          const [input] = argumentsList
          const text = typeof input === 'string' ? input : input.text
          if (text.includes('/* processImageDeletionPage:lock */')) {
            call2EnteredLock.resolve()
          }
          return Reflect.apply(target, thisArg, argumentsList)
        },
      })
    }

    const first = processImageDeletionPage(fixture.imageId, {
      retirement: { family: 'complete' },
      beginTransaction: call1Begin,
    })
    let second: Promise<void> | undefined
    try {
      await Promise.race([
        call1HoldingLock.promise,
        first.then(() => {
          throw new Error('first deletion page settled before its complete query')
        }),
      ])
      second = processImageDeletionPage(fixture.imageId, {
        retirement: { family: 'complete' },
        beginTransaction: call2Begin,
      })
      await Promise.race([
        call2EnteredLock.promise,
        second.then(() => {
          throw new Error('second deletion page settled before its lock query')
        }),
      ])
      releaseCall1.resolve()
      // First caller committed deletion_posts_completed_at and is still paused before its own
      // storage cleanup, so the storage deletion below must come from the waiting second caller.
      await second
      const image = await getImageByIdFromPrimary(fixture.imageId, true)
      await expect(storage.deleted()).resolves.toContainEqual({
        Bucket: storage.buckets.images,
        Key: image!.s3_key,
      })
      releaseCall1Cleanup.resolve()
      await first
    } finally {
      releaseCall1.resolve()
      releaseCall1Cleanup.resolve()
      await Promise.allSettled([first, second])
    }
  })

  it('returns cleanly when the image row disappears before the deletion page acquires its row lock', async () => {
    const fixture = await createImageDeletionFixture(0)
    await markImageDeleted(fixture.imageId)
    const image = await getImageByIdFromPrimary(fixture.imageId, true)
    const storage = await seedOwnedUploadCleanupStorage([image!.id, image!.s3_key])

    let deletedBeforeLock = false
    const capture = captureImageDeletionTransactions()
    const racingBegin: typeof capture.beginTransaction = async (...args) => {
      const tx = await capture.beginTransaction(...args)
      return new Proxy(tx, {
        async apply(target, thisArg, argumentsList: Parameters<typeof tx>) {
          const [input] = argumentsList
          const text = typeof input === 'string' ? input : input.text
          if (!deletedBeforeLock && text.includes('/* processImageDeletionPage:lock */')) {
            deletedBeforeLock = true
            await deletePendingImage(fixture.imageId)
          }
          return Reflect.apply(target, thisArg, argumentsList)
        },
      })
    }

    await expect(
      processImageDeletionPage(fixture.imageId, {
        retirement: { family: 'complete' },
        beginTransaction: racingBegin,
      }),
    ).resolves.toBeUndefined()

    expect(deletedBeforeLock).toBe(true)
    await expect(storage.deleted()).resolves.toEqual([])
  })
})

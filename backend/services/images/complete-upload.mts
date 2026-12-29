import type { MediaBody } from '@vouchington/media'
import { isUniqueViolation } from '@vouchington/postgres'
import { enqueueExtractImageMetadata } from '@queues/image-uploads/enqueues'
import onError from '@modules/on-error'
import createHttpError from 'http-errors'
import {
  getImageByIdFromPrimary,
  getImageByUploaderAndHash,
  hasFlaggedOrDeletedImageByHash,
} from './get.mts'
import {
  deletePendingImage,
  persistImageHashWhileProcessing,
  replaceFailedImage,
} from './complete-upload-digest.mts'
import {
  claimImageUpload,
  markImageUploadSourceDeleted,
  persistPromotedImageKey,
  reopenTerminalStorageCleanup,
} from './complete-upload-state.mts'
import { deriveUploadStatus } from './get-upload-state.mts'
import { freezeImageUpload } from './freeze-upload.mts'
import {
  deleteImageUploadSourceFromS3,
  getImageUploadSourceFromS3,
  promoteFrozenImageToS3,
} from './s3-upload-lifecycle.mts'
import { cleanupRejectedPromotionObject } from './storage-objects.mts'
import { markImageUploadFailed } from './upload-state.mts'

const FLAGGED_IMAGE_MESSAGE = 'Image was previously flagged and deleted'

export async function completeImageUpload(user: { id: string }, imageId: string) {
  const claim = await claimImageUpload(user.id, imageId)
  if (!claim.claimed) return claim.image

  const image = claim.image
  let frozen: Awaited<ReturnType<typeof freezeImageUpload>> | undefined
  try {
    const source = await getImageUploadSourceFromS3(image)
    if (!source.Body) throw new Error('S3 response body is empty')
    frozen = await freezeImageUpload(source.Body as unknown as MediaBody)

    if (await hasFlaggedOrDeletedImageByHash(frozen.sha256)) {
      await deleteDuplicateUpload(image, imageId)
      throw createHttpError(400, FLAGGED_IMAGE_MESSAGE)
    }

    const existingImage = await getImageByUploaderAndHash(user.id, frozen.sha256, true)
    if (existingImage?.deleted_at) {
      await deleteDuplicateUpload(image, imageId)
      throw createHttpError(400, FLAGGED_IMAGE_MESSAGE)
    }

    let processingImage
    try {
      if (
        existingImage &&
        existingImage.id !== imageId &&
        deriveUploadStatus(existingImage) === 'failed'
      ) {
        processingImage = await replaceFailedImage(existingImage, image, frozen.sha256)
        if (processingImage.id !== imageId) return processingImage
      } else if (existingImage && existingImage.id !== imageId) {
        await deleteDuplicateUpload(image, imageId)
        return existingImage
      } else {
        try {
          processingImage = await persistImageHashWhileProcessing(frozen.sha256, imageId)
        } catch (err) {
          if (!isUniqueViolation(err)) throw err
          await deleteDuplicateUpload(image, imageId)
          const winner = await getImageByUploaderAndHash(user.id, frozen.sha256, true)
          if (winner?.deleted_at) throw createHttpError(400, FLAGGED_IMAGE_MESSAGE)
          if (winner) return winner
          throw err
        }
      }
    } catch (err) {
      if (isFlaggedImageError(err)) {
        await deleteDuplicateUpload(image, imageId)
      }
      throw err
    }

    const promotion = await promoteFrozenImageToS3(processingImage.s3_key, {
      filename: frozen.filename,
      sha256: frozen.sha256,
      contentType: source.ContentType,
    })

    try {
      processingImage = await persistPromotedImageKey(imageId, frozen.sha256, promotion.s3Key)
    } catch (err) {
      await cleanupRejectedPromotionIfTerminal(imageId, promotion.s3Key)
      throw err
    }

    try {
      await deleteImageUploadSourceFromS3(image)
      await markImageUploadSourceDeleted(imageId)
    } catch (err) {
      onError(err as Error)
    }

    try {
      await enqueueExtractImageMetadata(imageId)
    } catch (err) {
      onError(err as Error)
    }
    return processingImage
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err)
    await markImageUploadFailed(imageId, errorMessage)
    throw err
  } finally {
    if (frozen) {
      try {
        await frozen.cleanup()
      } catch (err) {
        onError(err instanceof Error ? err : new Error(String(err)))
      }
    }
  }
}

async function cleanupRejectedPromotionIfTerminal(imageId: string, s3Key: string): Promise<void> {
  try {
    const image = await getImageByIdFromPrimary(imageId, true)
    if (!image?.deleted_at && !image?.upload_failed_at) return
    await cleanupRejectedPromotionObject(s3Key, () => reopenTerminalStorageCleanup(imageId))
  } catch (err) {
    onError(err as Error)
  }
}

async function deleteDuplicateUpload(
  image: Parameters<typeof deleteImageUploadSourceFromS3>[0],
  imageId: string,
): Promise<void> {
  await deleteImageUploadSourceFromS3(image)
  await deletePendingImage(imageId).catch(onError)
}

function isFlaggedImageError(err: unknown): boolean {
  return (
    err instanceof Error &&
    'status' in err &&
    err.status === 400 &&
    err.message === FLAGGED_IMAGE_MESSAGE
  )
}

import onError from '@modules/on-error'
import { markImageUploadSourceDeleted } from './complete-upload-state.mts'
import { deleteImageUploadSourceFromS3 } from './s3-upload-lifecycle.mts'
import {
  deleteRetiredImageStorageObjectFromS3,
  retireImageStorageObjectIfUnused,
} from './storage-objects.mts'

type DeletedStorageImage = {
  id: string
  s3_key: string
  sha_256: Buffer | null
  upload_staged_at: Date | null
  upload_promoted_at?: Date | null
  quarantined_at?: Date | null
}

/**
 * Acknowledge `upload_source_deleted_at` only after the staging object is gone AND the shared
 * storage row is either retired (now owned by the retiredStorage sweep) or still in use by
 * another live image. An S3 failure after retirement is retried by the retiredStorage sweep.
 */
export async function cleanupDeletedImageStorage(image: DeletedStorageImage): Promise<void> {
  let stagingOk = image.upload_staged_at === null
  if (!stagingOk) {
    try {
      await deleteImageUploadSourceFromS3(image)
      stagingOk = true
    } catch (err) {
      onError(err as Error)
    }
  }

  const hasSharedObject =
    image.s3_key !== image.id || image.sha_256 !== null || image.upload_staged_at === null
  let retired: Awaited<ReturnType<typeof retireImageStorageObjectIfUnused>> | undefined
  let retireOk = !hasSharedObject
  if (hasSharedObject) {
    try {
      retired = await retireImageStorageObjectIfUnused(image.s3_key)
      retireOk = true
    } catch (err) {
      onError(err as Error)
    }
  }

  if (stagingOk && retireOk) {
    try {
      await markImageUploadSourceDeleted(image.id)
    } catch (err) {
      onError(err as Error)
    }
  }

  if (retired?.retired) {
    try {
      await deleteRetiredImageStorageObjectFromS3(retired.s3Key, retired.storageObjectId)
    } catch (err) {
      onError(err as Error)
    }
  }
}

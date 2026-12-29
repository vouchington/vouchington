import onError from '@modules/on-error'
import { markImageUploadSourceDeleted } from './complete-upload-state.mts'
import { deleteImageUploadSourceFromS3 } from './s3-upload-lifecycle.mts'
import { retireAndDeleteSharedImageStorage } from './storage-objects.mts'

type DeletedStorageImage = {
  id: string
  s3_key: string
  sha_256: Buffer | null
  upload_staged_at: Date | null
  upload_promoted_at?: Date | null
  quarantined_at?: Date | null
}

export async function cleanupDeletedImageStorage(image: DeletedStorageImage): Promise<void> {
  try {
    if (image.upload_staged_at !== null) {
      await deleteImageUploadSourceFromS3(image)
      await markImageUploadSourceDeleted(image.id)
    }
  } catch (err) {
    onError(err as Error)
  }
  const hasSharedObject =
    image.s3_key !== image.id || image.sha_256 !== null || image.upload_staged_at === null
  if (!hasSharedObject) return
  try {
    await retireAndDeleteSharedImageStorage(image.s3_key)
    if (image.upload_staged_at === null) {
      await markImageUploadSourceDeleted(image.id)
    }
  } catch (err) {
    onError(err as Error)
  }
}

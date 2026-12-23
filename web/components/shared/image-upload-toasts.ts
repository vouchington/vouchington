import type { Translator } from '@ts-shared/ui-messages'
import { ImageBlockedError, ImageProcessingTimeoutError } from '@/lib/api/client/images'
import { IMAGE_UPLOAD_FAILED, ImageUnavailableError } from '@/lib/api/client/image-upload-errors'
import onError from '@/lib/on-error/on-error'
import { toast } from 'sonner'

export function countRejected(
  uploadResults: PromiseSettledResult<string>[],
  ErrorClass: new (...args: never[]) => Error,
) {
  return uploadResults.filter(
    result => result.status === 'rejected' && result.reason instanceof ErrorClass,
  ).length
}

interface KnownUploadFailures {
  blockedCount: number
  timeoutCount: number
  unavailableCount: number
}

export function showKnownUploadErrors(
  t: Translator,
  { blockedCount, timeoutCount, unavailableCount }: KnownUploadFailures,
) {
  if (blockedCount > 0) {
    toast.error(
      blockedCount === 1
        ? t('extracted.actions.imageBlockedByContentModeration_5a4d1745')
        : t('extracted.actions.countImagesBlockedByContentModeration_74284f26', {
            count: blockedCount,
          }),
    )
  }

  if (timeoutCount > 0) {
    toast.error(
      timeoutCount === 1
        ? t('extracted.actions.imageIsStillProcessingPleaseRefresh_6f3958ea')
        : t('extracted.actions.countImagesAreStillProcessingPlease_c68688c7', {
            count: timeoutCount,
          }),
    )
  }

  if (unavailableCount > 0) {
    toast.error(
      unavailableCount === 1
        ? t('shared.requestError.imageUnavailable')
        : t('shared.requestError.imagesUnavailable', { count: unavailableCount }),
    )
  }
}

export function showOtherMultipleUploadErrors(
  t: Translator,
  validFileCount: number,
  failCount: number,
  knownFailCount: number,
) {
  const otherFailCount = failCount - knownFailCount
  if (otherFailCount === 0) return

  const successCount = validFileCount - failCount
  if (successCount === 0 && knownFailCount === 0) {
    toast.error(
      validFileCount === 1
        ? t('shared.requestError.image')
        : t('extracted.actions.failedToUploadImagesPleaseTry_f6983f3d'),
    )
    return
  }

  toast.error(
    t('extracted.actions.failedOfTotalImagesFailedTo_18da2c5f', {
      failed: otherFailCount,
      total: validFileCount,
    }),
  )
}

export function showSingleUploadError(err: unknown, t: Translator) {
  if (err instanceof ImageBlockedError) {
    toast.error(t('extracted.actions.imageBlockedByContentModeration_5a4d1745'))
  } else if (err instanceof ImageProcessingTimeoutError) {
    toast.error(t('extracted.actions.imageIsStillProcessingPleaseRefresh_6f3958ea'))
  } else if (err instanceof ImageUnavailableError) {
    toast.error(t('shared.requestError.imageUnavailable'))
  } else {
    const failed = t('shared.requestError.image')
    onError(err, {
      fallback: failed,
      displayMessageByCode: {
        [IMAGE_UPLOAD_FAILED]: failed,
      },
    })
  }
}

import type { MessageKey, Translator } from '@ts-shared/ui-messages'
import { ApiError } from '@vouchington/api-client'

export const IMAGE_NOT_READY = 'IMAGE_NOT_READY'
export const IMAGE_NOT_READY_MESSAGE: MessageKey = 'shared.imageUpload.notReady'
export const IMAGE_PLACEMENT_LIMIT_REACHED = 'IMAGE_PLACEMENT_LIMIT_REACHED'
export const IMAGE_PLACEMENT_LIMIT_MESSAGE: MessageKey = 'shared.imageUpload.placementLimit'

export function getPostImageUpdateFailureMessage(
  error: unknown,
  t: Translator,
  postImageLimitMessage?: string,
): string {
  if (!(error instanceof ApiError)) {
    return t('shared.imageUpload.postSavedNoImages')
  }
  if (error.code === 'POST_IMAGE_LIMIT_REACHED' && postImageLimitMessage) {
    return postImageLimitMessage
  }
  const message =
    error.code === IMAGE_PLACEMENT_LIMIT_REACHED ? t(IMAGE_PLACEMENT_LIMIT_MESSAGE) : error.message
  return t('shared.imageUpload.postSavedReason', { reason: message })
}

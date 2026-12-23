'use client'

import { ApiError } from '@vouchington/api-client'

// Marks a failure found in the browser, so the uploader can show a translated message.
const IMAGE_UPLOAD_FAILED = 'IMAGE_UPLOAD_FAILED'

class ImageBlockedError extends Error {
  imageId: string
  constructor(imageId: string) {
    super('Image blocked by content moderation')
    this.name = 'ImageBlockedError'
    this.imageId = imageId
  }
}

class ImageProcessingTimeoutError extends Error {
  imageId: string
  constructor(imageId: string) {
    super('Image processing timed out')
    this.name = 'ImageProcessingTimeoutError'
    this.imageId = imageId
  }
}

function imageUploadFailedError(message: string, status: number): ApiError {
  return new ApiError(message, status, { code: IMAGE_UPLOAD_FAILED })
}

/** The same picture already exists as an image that this person cannot use. */
class ImageUnavailableError extends Error {
  imageId: string
  constructor(imageId: string) {
    super('Image upload matched an image that is not available to this user')
    this.name = 'ImageUnavailableError'
    this.imageId = imageId
  }
}

export {
  IMAGE_UPLOAD_FAILED,
  ImageBlockedError,
  ImageProcessingTimeoutError,
  ImageUnavailableError,
  imageUploadFailedError,
}

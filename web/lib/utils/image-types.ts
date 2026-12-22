import type { Translator } from '@ts-shared/ui-messages'

const SUPPORTED_IMAGE_TYPES = [
  'image/jpeg',
  'image/jpg', // non-standard but mirrors backend's 'jpg' extension support
  'image/png',
  'image/webp',
  'image/gif',
  'image/tiff',
  'image/avif',
  'image/heif',
  'image/heic',
]

export const SUPPORTED_IMAGE_ACCEPT = SUPPORTED_IMAGE_TYPES.join(',')

export function validateImageFile(file: File, t: Translator): string | null {
  if (!SUPPORTED_IMAGE_TYPES.includes(file.type)) {
    return t('shared.imageUpload.unsupported')
  }
  if (file.size > 50 * 1024 * 1024) {
    return t('shared.imageUpload.tooLarge')
  }
  return null
}

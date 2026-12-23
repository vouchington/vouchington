import { createTranslator } from '@ts-shared/ui-messages'
import { catalogTreeForLocale } from '@ts-shared/ui-messages/load-catalog-json'
import { ApiError } from '@vouchington/api-client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ImageUnavailableError, imageUploadFailedError } from '@/lib/api/client/image-upload-errors'
import { showSingleUploadError } from '../image-upload-toasts'

const { mockToastError } = vi.hoisted(() => ({
  mockToastError: vi.fn<(message: string) => void>(),
}))
vi.mock(
  import('sonner'),
  () => ({ toast: { error: mockToastError } }) as unknown as typeof import('sonner'),
)

describe('showSingleUploadError', () => {
  beforeEach(() => {
    mockToastError.mockClear()
  })

  it.each([
    [
      'an image that belongs to someone else',
      new ImageUnavailableError('image-1'),
      'No se puede usar esta imagen. Elige otra.',
    ],
    [
      'a refused file transfer',
      imageUploadFailedError('Failed to upload image: Forbidden', 403),
      'No se pudo subir la imagen. Vuelve a intentarlo.',
    ],
    [
      'a file that could not be processed',
      imageUploadFailedError('Image processing failed', 422),
      'No se pudo subir la imagen. Vuelve a intentarlo.',
    ],
  ])('shows %s in the language of the reader', (_case, error, message) => {
    showSingleUploadError(error, createTranslator('es', catalogTreeForLocale('es')))

    expect(mockToastError).toHaveBeenCalledExactlyOnceWith(message)
  })

  it('keeps the message the server sent with a refused request', () => {
    showSingleUploadError(
      new ApiError('Daily upload limit reached', 400),
      createTranslator('es', catalogTreeForLocale('es')),
    )

    expect(mockToastError).toHaveBeenCalledExactlyOnceWith('Daily upload limit reached')
  })
})

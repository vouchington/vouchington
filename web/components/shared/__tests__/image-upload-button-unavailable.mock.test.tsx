import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { uploadImageFile } from '@/lib/api/client/images'
import { ImageUnavailableError } from '@/lib/api/client/image-upload-errors'
import { ImageUploadButton } from '../image-upload-button'

vi.mock(import('@/lib/api/client/images'), async importOriginal => ({
  ...(await importOriginal()),
  uploadImageFile: vi.fn<typeof uploadImageFile>(),
}))
const { mockToastError } = vi.hoisted(() => ({
  mockToastError: vi.fn<(message: string) => void>(),
}))
vi.mock(
  import('sonner'),
  () => ({ toast: { error: mockToastError } }) as unknown as typeof import('sonner'),
)

const unavailable = new ImageUnavailableError('image-1')

describe('ImageUploadButton with several images, some not available', () => {
  beforeEach(() => {
    mockToastError.mockClear()
  })

  it.each([
    ['one image', [unavailable], ['This image can’t be used. Choose a different one.']],
    ['two images', [unavailable, unavailable], ['2 images can’t be used. Choose different ones.']],
    [
      'a mixed batch',
      [unavailable, new Error('Network error')],
      [
        'This image can’t be used. Choose a different one.',
        '1 of 2 images failed to upload or process.',
      ],
    ],
  ])('explains %s', async (_name, errors, messages) => {
    for (const error of errors) vi.mocked(uploadImageFile).mockRejectedValueOnce(error)
    const uploadEnded = Promise.withResolvers<void>()
    const { container } = render(
      <ImageUploadButton
        onUploaded={vi.fn<() => void>()}
        onUploadEnd={() => uploadEnded.resolve()}
        multiple
      />,
    )

    fireEvent.change(container.querySelector('input[type="file"]')!, {
      target: {
        files: errors.map((_, index) => new File(['x'], `${index}.jpg`, { type: 'image/jpeg' })),
      },
    })
    await act(async () => uploadEnded.promise)

    expect(mockToastError.mock.calls.map(([message]) => message)).toEqual(messages)
    expect(screen.getByRole('button')).toBeEnabled()
  })
})

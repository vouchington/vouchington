import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock(
  import('../instance'),
  () =>
    ({
      clientApi: {
        get: vi.fn<VitestLooseMock>(),
        post: vi.fn<VitestLooseMock>(),
      },
    }) as unknown as typeof import('../instance'),
)

import { clientApi } from '../instance'
import { ImageBlockedError, uploadImageFile } from '../images'
import {
  flushMicrotasks,
  makeState,
  MockEventSource,
} from '../../../../test-helpers/lib/api/client/images'

const mockPost = vi.mocked(clientApi.post)
const opened = vi.fn<(source: MockEventSource) => void>()
const mockGet = vi.mocked(clientApi.get)

describe('images', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal(
      'EventSource',
      class extends MockEventSource {
        constructor(url: string) {
          super(url)
          opened(this)
        }
      },
    )
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
    vi.unstubAllGlobals()
  })

  describe('uploadImageFile', () => {
    it('waits until ready after REST reports upload complete while moderation is pending', async () => {
      mockPost
        .mockResolvedValueOnce({
          upload: {
            image_id: 'new-id',
            upload_url: 'https://example.test/upload',
            content_type: 'image/png',
            expires_at: '2030-01-01T00:00:00Z',
          },
        })
        .mockResolvedValueOnce({ image: { id: 'new-id', upload_status: 'complete' } })
      mockGet.mockResolvedValueOnce({
        upload_state: makeState({ id: 'new-id', ready: false, upload_status: 'complete' }),
      })

      const fetchMock = vi
        .fn<() => unknown>()
        .mockResolvedValue(new Response(null, { status: 200 }))
      vi.stubGlobal('fetch', fetchMock)

      const file = new File(['x'], 'a.png', { type: 'image/png' })
      let settled = false
      const uploadPromise = uploadImageFile(file).then(id => {
        settled = true
        return id
      })
      await flushMicrotasks()
      await vi.advanceTimersByTimeAsync(0)
      expect(settled).toBe(false)
      opened.mock.calls[0]![0].emit(
        'state',
        makeState({ id: 'new-id', upload_status: 'complete', ready: true }),
      )

      const id = await uploadPromise
      expect(id).toBe('new-id')
    })

    it('streams until ready when completion returns processing', async () => {
      mockPost
        .mockResolvedValueOnce({
          upload: {
            image_id: 'new-id',
            upload_url: 'https://example.test/upload',
            content_type: 'image/png',
            expires_at: '2030-01-01T00:00:00Z',
          },
        })
        .mockResolvedValueOnce({ image: { id: 'new-id', upload_status: 'processing' } })
      mockGet.mockResolvedValueOnce({ upload_state: makeState({ id: 'new-id' }) })
      const fetchMock = vi
        .fn<() => unknown>()
        .mockResolvedValue(new Response(null, { status: 200 }))
      vi.stubGlobal('fetch', fetchMock)

      const file = new File(['x'], 'a.png', { type: 'image/png' })
      const uploadPromise = uploadImageFile(file)
      await flushMicrotasks()
      await vi.advanceTimersByTimeAsync(0)
      opened.mock.calls[0]![0].emit(
        'state',
        makeState({ id: 'new-id', upload_status: 'complete', ready: true }),
      )

      const id = await uploadPromise
      expect(id).toBe('new-id')
    })

    it('propagates ImageBlockedError when moderation blocks the image', async () => {
      mockPost
        .mockResolvedValueOnce({
          upload: {
            image_id: 'new-id',
            upload_url: 'https://example.test/upload',
            content_type: 'image/png',
            expires_at: '2030-01-01T00:00:00Z',
          },
        })
        .mockResolvedValueOnce({ image: { id: 'new-id', upload_status: 'processing' } })
      mockGet.mockResolvedValueOnce({
        upload_state: makeState({ id: 'new-id', blocked: true, upload_status: 'complete' }),
      })

      const fetchMock = vi
        .fn<() => unknown>()
        .mockResolvedValue(new Response(null, { status: 200 }))
      vi.stubGlobal('fetch', fetchMock)

      const file = new File(['x'], 'a.png', { type: 'image/png' })
      await expect(uploadImageFile(file)).rejects.toBeInstanceOf(ImageBlockedError)
    })

    it('propagates ApiError when the image reaches a failed state', async () => {
      mockPost
        .mockResolvedValueOnce({
          upload: {
            image_id: 'new-id',
            upload_url: 'https://example.test/upload',
            content_type: 'image/png',
            expires_at: '2030-01-01T00:00:00Z',
          },
        })
        .mockResolvedValueOnce({ image: { id: 'new-id', upload_status: 'processing' } })
      mockGet.mockResolvedValueOnce({
        upload_state: makeState({
          id: 'new-id',
          upload_status: 'failed',
          upload_error: 'corrupt png',
        }),
      })

      const fetchMock = vi
        .fn<() => unknown>()
        .mockResolvedValue(new Response(null, { status: 200 }))
      vi.stubGlobal('fetch', fetchMock)

      const file = new File(['x'], 'a.png', { type: 'image/png' })
      await expect(uploadImageFile(file)).rejects.toMatchObject({
        name: 'ApiError',
        code: 'IMAGE_UPLOAD_FAILED',
      })
    })
  })
})

import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'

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

import { flushMicrotasks, MockEventSource } from '../../../../test-helpers/lib/api/client/images'
import { clientApi } from '../instance'
import { ImageBlockedError, uploadImageFile } from '../images'

const opened = vi.fn<(source: MockEventSource) => void>()

class CapturingEventSource extends MockEventSource {
  constructor(url: string) {
    super(url)
    opened(this)
  }
}
const mockPost = vi.mocked(clientApi.post)
const mockGet = vi.mocked(clientApi.get)

const UPLOAD_URL_POST = {
  upload: {
    image_id: 'new-id',
    upload_url: 'https://example.test/upload',
    content_type: 'image/png',
    expires_at: '2030-01-01T00:00:00Z',
  },
}

function makeCompletePost(overrides: { id: string; upload_status: string }) {
  return { image: { upload_error: null, ...overrides } }
}

describe('uploadImageFile — same-user dedup terminal states from REST probe', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('EventSource', CapturingEventSource)
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 200 })),
    )
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.resetAllMocks()
    vi.unstubAllGlobals()
  })

  it('returns immediately when the REST probe reports the deduped image is already ready', async () => {
    mockPost
      .mockResolvedValueOnce(UPLOAD_URL_POST)
      .mockResolvedValueOnce(makeCompletePost({ id: 'existing-id', upload_status: 'complete' }))
    mockGet.mockResolvedValueOnce({
      upload_state: {
        id: 'existing-id',
        upload_status: 'processing',
        upload_error: null,
        ready: true,
        blocked: false,
      },
    })

    const file = new File(['x'], 'a.png', { type: 'image/png' })
    const id = await uploadImageFile(file)

    expect(id).toBe('existing-id')
    expect(opened.mock.calls.some(([source]) => source.url.includes('existing-id'))).toBe(false)
  })

  it('waits via pollImageUntilUploaded when the REST probe reports upload complete and moderation pending', async () => {
    mockPost
      .mockResolvedValueOnce(UPLOAD_URL_POST)
      .mockResolvedValueOnce(makeCompletePost({ id: 'existing-id', upload_status: 'complete' }))
    mockGet
      .mockResolvedValueOnce({
        upload_state: {
          id: 'existing-id',
          upload_status: 'complete',
          upload_error: null,
          ready: false,
          blocked: false,
        },
      })
      .mockResolvedValueOnce({
        upload_state: {
          id: 'existing-id',
          upload_status: 'complete',
          upload_error: null,
          ready: false,
          blocked: false,
        },
      })

    const file = new File(['x'], 'a.png', { type: 'image/png' })
    let settled = false
    const promise = uploadImageFile(file).then(id => {
      settled = true
      return id
    })
    await flushMicrotasks()
    await vi.advanceTimersByTimeAsync(0)

    expect(settled).toBe(false)
    expect(opened).toHaveBeenCalledTimes(1)
    expect(opened.mock.calls[0]![0].url).toBe('/api/v1/images/existing-id/state/stream')

    opened.mock.calls[0]![0].emit('state', {
      id: 'existing-id',
      upload_status: 'complete',
      upload_error: null,
      ready: true,
      blocked: false,
    })

    await expect(promise).resolves.toBe('existing-id')
  })

  it('throws ImageBlockedError when the REST probe shows the deduped image is blocked', async () => {
    mockPost
      .mockResolvedValueOnce(UPLOAD_URL_POST)
      .mockResolvedValueOnce(makeCompletePost({ id: 'existing-id', upload_status: 'complete' }))
    mockGet.mockResolvedValueOnce({
      upload_state: {
        id: 'existing-id',
        upload_status: 'complete',
        upload_error: null,
        ready: false,
        blocked: true,
      },
    })

    const file = new File(['x'], 'a.png', { type: 'image/png' })
    await expect(uploadImageFile(file)).rejects.toBeInstanceOf(ImageBlockedError)
  })

  it('throws ApiError when the REST probe shows the deduped image has failed', async () => {
    mockPost
      .mockResolvedValueOnce(UPLOAD_URL_POST)
      .mockResolvedValueOnce(makeCompletePost({ id: 'existing-id', upload_status: 'failed' }))
    mockGet.mockResolvedValueOnce({
      upload_state: {
        id: 'existing-id',
        upload_status: 'failed',
        upload_error: 'processing error',
        ready: false,
        blocked: false,
      },
    })

    const file = new File(['x'], 'a.png', { type: 'image/png' })
    await expect(uploadImageFile(file)).rejects.toMatchObject({
      name: 'ApiError',
      message: 'processing error',
      code: 'IMAGE_UPLOAD_FAILED',
    })
  })
})

describe('uploadImageFile object upload failure', () => {
  afterEach(() => {
    vi.resetAllMocks()
    vi.unstubAllGlobals()
  })

  it('reports an unsuccessful object upload before requesting completion', async () => {
    mockPost.mockResolvedValueOnce(UPLOAD_URL_POST)
    vi.stubGlobal(
      'fetch',
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response(null, { status: 403, statusText: 'Forbidden' })),
    )
    const file = new File(['x'], 'a.png', { type: 'image/png' })

    await expect(uploadImageFile(file)).rejects.toMatchObject({
      name: 'ApiError',
      message: 'Failed to upload image: Forbidden',
      code: 'IMAGE_UPLOAD_FAILED',
    })
    expect(mockPost).toHaveBeenCalledTimes(1)
  })
})

import { captureException } from '@sentry/nextjs'
import { ApiError } from '@vouchington/api-client'
import { notFound, unstable_rethrow } from 'next/navigation'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { readOptionalSection } from './read-optional-section'

vi.mock(import('@sentry/nextjs'), () => ({ captureException: vi.fn<VitestLooseMock>() }))
vi.mock<typeof import('@/lib/auth/get-current-user')>(
  import('@/lib/auth/get-current-user'),
  () => ({ getCurrentUser: vi.fn<typeof getCurrentUser>() }),
)

describe('readOptionalSection', () => {
  beforeEach(() => vi.clearAllMocks())

  describe('without a session', () => {
    beforeEach(() => {
      vi.mocked(getCurrentUser).mockResolvedValue(null)
    })

    // The API client gives 401, 403 and 404 Next's notFound digest, so they look like signals.
    it.each([401, 403, 404, 500])('reports an API %i and returns null', async status => {
      const failure = new ApiError('unavailable', status)

      await expect(readOptionalSection(Promise.reject(failure), 'aside')).resolves.toBeNull()
      expect(captureException).toHaveBeenCalledExactlyOnceWith(failure, {
        tags: { context: 'aside' },
      })
    })
  })

  describe('for a signed-in viewer', () => {
    beforeEach(() => {
      vi.mocked(getCurrentUser).mockResolvedValue({ id: 'viewer' } as never)
    })

    it.each([new ApiError('unavailable', 500), new Error('offline')])(
      'throws %s on to the error UI, leaving the report to it',
      async failure => {
        await expect(readOptionalSection(Promise.reject(failure), 'aside')).rejects.toBe(failure)
        expect(captureException).not.toHaveBeenCalled()
      },
    )

    it.each([401, 403, 404])('throws an API %i on as an error Next cannot route', async status => {
      const request = Promise.reject(new ApiError('unavailable', status))

      const thrown = await readOptionalSection(request, 'aside').catch((err: unknown) => err)

      expect(thrown).toEqual(new Error(`aside read failed with API ${status}`))
      expect(() => unstable_rethrow(thrown)).not.toThrow()
      expect(captureException).not.toHaveBeenCalled()
    })
  })

  it('propagates a Next routing signal without reporting it', async () => {
    const request = Promise.resolve().then(() => notFound())

    await expect(readOptionalSection(request, 'aside')).rejects.toMatchObject({
      digest: 'NEXT_HTTP_ERROR_FALLBACK;404',
    })
    expect(captureException).not.toHaveBeenCalled()
  })
})

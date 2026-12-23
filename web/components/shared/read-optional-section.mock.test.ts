import { captureException } from '@sentry/nextjs'
import { ApiError } from '@vouchington/api-client'
import { notFound } from 'next/navigation'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readOptionalSection } from './read-optional-section'

vi.mock(import('@sentry/nextjs'), () => ({ captureException: vi.fn<VitestLooseMock>() }))
describe('readOptionalSection', () => {
  beforeEach(() => vi.clearAllMocks())

  // The API client gives 401, 403 and 404 Next's notFound digest, so they look like signals.
  it.each([401, 403, 404, 500])('reports an API %i once and returns null', async status => {
    const failure = new ApiError('unavailable', status)

    await expect(readOptionalSection(Promise.reject(failure), 'aside')).resolves.toBeNull()
    expect(captureException).toHaveBeenCalledExactlyOnceWith(failure, {
      tags: { context: 'aside' },
    })
  })

  it('reports a failure that is not from the API once and returns null', async () => {
    const failure = new Error('offline')

    await expect(readOptionalSection(Promise.reject(failure), 'aside')).resolves.toBeNull()
    expect(captureException).toHaveBeenCalledExactlyOnceWith(failure, {
      tags: { context: 'aside' },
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

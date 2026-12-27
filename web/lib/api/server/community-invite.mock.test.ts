import { ApiError } from '@vouchington/api-client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { previewCommunityInvite } from './community-invite'

const { post, captureException } = vi.hoisted(() => ({
  post: vi.fn<VitestLooseMock>(),
  captureException: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/auth/request-login-href'), () => ({
  requestLoginHref: async () => '/login?next=/communities/invite/abc',
}))
vi.mock(
  import('./instance'),
  () => ({ serverApi: { post } }) as unknown as typeof import('./instance'),
)
vi.mock(import('@sentry/nextjs'), () => ({ captureException }))
vi.mock(import('next/navigation'), () => ({
  redirect: (path: string) => {
    throw new Error(path)
  },
}))

describe('previewCommunityInvite', () => {
  beforeEach(() => vi.clearAllMocks())

  it('redirects to login if the session expires before preview', async () => {
    post.mockRejectedValueOnce(new ApiError('Unauthorized', 401))
    await expect(previewCommunityInvite('abc')).rejects.toThrow(
      '/login?next=/communities/invite/abc',
    )
    expect(captureException).not.toHaveBeenCalled()
  })

  const id = `id-${crypto.randomUUID()}`

  it('preserves a successful empty ID preview', async () => {
    post.mockResolvedValueOnce({ name: null })
    await expect(previewCommunityInvite(id)).resolves.toEqual({ name: null })
  })

  it('reports a network failure and returns no preview for an ID link', async () => {
    const error = new TypeError('Failed to fetch')
    post.mockRejectedValueOnce(error)
    await expect(previewCommunityInvite(id)).resolves.toBeNull()
    expect(captureException).toHaveBeenCalledWith(error, expect.anything())
  })

  it.each([
    [429, 0],
    [503, 1],
    [408, 1],
    [0, 1],
  ])('returns no preview after a %i failure for an ID link', async (status, reports) => {
    post.mockRejectedValueOnce(new ApiError('Preview unavailable', status))
    await expect(previewCommunityInvite(id)).resolves.toBeNull()
    expect(captureException).toHaveBeenCalledTimes(reports)
  })
})

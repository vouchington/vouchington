import { ApiError } from '@vouchington/api-client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { previewEmailUnsubscribe } from './email-unsubscribe'

const post = vi.hoisted(() => vi.fn<VitestLooseMock>())
vi.mock(
  import('./instance'),
  () => ({ serverApi: { post } }) as unknown as typeof import('./instance'),
)

describe('previewEmailUnsubscribe', () => {
  beforeEach(() => vi.clearAllMocks())

  it('sends the token in the body and returns the category', async () => {
    post.mockResolvedValueOnce({ category: 'community_digest' })
    await expect(previewEmailUnsubscribe('signed-token')).resolves.toBe('community_digest')
    expect(post).toHaveBeenCalledWith('/api/v1/email-unsubscribe/preview', {
      token: 'signed-token',
    })
  })

  it('skips requests for missing or oversized tokens', async () => {
    await expect(previewEmailUnsubscribe('')).resolves.toBeNull()
    await expect(previewEmailUnsubscribe('a'.repeat(1025))).resolves.toBeNull()
    expect(post).not.toHaveBeenCalled()
  })

  it('recognizes invalid links', async () => {
    post.mockRejectedValueOnce(new ApiError('Invalid token', 400))
    await expect(previewEmailUnsubscribe('invalid')).resolves.toBeNull()
  })

  it('reports an unavailable preview without the request details', async () => {
    post.mockRejectedValueOnce(
      new ApiError('Request with signed-token', 503, {
        code: { token: 'signed-token' },
        retry_after: Infinity,
        message: 'signed-token',
      }),
    )
    const preview = previewEmailUnsubscribe('signed-token')
    await expect(preview).rejects.toMatchObject({
      message: 'Email unsubscribe request failed',
      name: 'ApiError',
      status: 503,
    })
    await expect(preview).rejects.toHaveProperty('data', {})
  })
})

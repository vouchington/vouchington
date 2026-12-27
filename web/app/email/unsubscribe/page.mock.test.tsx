import '@/test-helpers/i18n/mock-json-messages'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '@vouchington/api-client'
import UnsubscribePage, { dynamic, generateMetadata } from './page'

const post = vi.hoisted(() => vi.fn<VitestLooseMock>())
vi.mock(
  import('@/lib/api/server/instance'),
  () =>
    ({
      serverApi: { post },
    }) as unknown as typeof import('@/lib/api/server/instance'),
)

describe('UnsubscribePage', () => {
  it.each([
    ['community_digest', 'community digests and moderation summaries'],
    ['news_digest', 'news digests'],
    ['outcome_emails', 'topics and news sources'],
  ] as const)('describes %s before submission', async (category, text) => {
    post.mockResolvedValueOnce({ category })
    render(await UnsubscribePage({ searchParams: Promise.resolve({ token: 'signed-token' }) }))

    expect(screen.getByRole('heading', { name: 'Unsubscribe' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Unsubscribe' })).toBeEnabled()
    expect(screen.getByRole('status')).toHaveTextContent(text)
    expect(screen.getByRole('link', { name: 'Notification Settings' })).toHaveAttribute(
      'href',
      '/my/notification-settings',
    )
    expect(dynamic).toBe('force-dynamic')
    expect((await generateMetadata()).title).toBe('Unsubscribe')
  })

  it.each([{}, { token: 'invalid' }])('disables the form for %j', async params => {
    if ('token' in params) post.mockRejectedValueOnce(new ApiError('Invalid token', 400))
    render(await UnsubscribePage({ searchParams: Promise.resolve(params) }))

    expect(screen.getByRole('alert')).toHaveTextContent('Invalid or missing unsubscribe token')
    expect(screen.getByRole('button', { name: 'Unsubscribe' })).toBeDisabled()
  })

  it('reports an unavailable preview without the request details', async () => {
    post.mockRejectedValueOnce(new ApiError('Request with signed-token', 503))
    await expect(
      UnsubscribePage({ searchParams: Promise.resolve({ token: 'signed-token' }) }),
    ).rejects.toMatchObject({
      message: 'Email unsubscribe request failed',
      cause: 503,
    })
  })
})

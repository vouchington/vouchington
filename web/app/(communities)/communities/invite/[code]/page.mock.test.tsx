import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ApiError } from '@vouchington/api-client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import Page from './page'

const { post, captureException, redeem, push } = vi.hoisted(() => ({
  post: vi.fn<VitestLooseMock>(),
  captureException: vi.fn<VitestLooseMock>(),
  redeem: vi.fn<VitestLooseMock>(),
  push: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/auth/request-login-href'), () => ({
  requestLoginHref: async () => '/login?next=/communities/invite/abc',
}))
vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: vi.fn<VitestLooseMock>().mockResolvedValue({ id: 'recipient' }),
}))
vi.mock(
  import('@/lib/api/server/instance'),
  () => ({ serverApi: { post } }) as unknown as typeof import('@/lib/api/server/instance'),
)
vi.mock(import('@/lib/api/client'), () => ({
  redeemInviteCode: redeem,
  decideCommunityInvite: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@sentry/nextjs'), () => ({ captureException }))
vi.mock(import('@/components/page-with-aside'), () => ({
  PageWithAside: ({ children }) => <main>{children}</main>,
}))
vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ push }),
      notFound: () => {
        throw new Error('not found')
      },
      redirect: (path: string) => {
        throw new Error(path)
      },
    }) as unknown as typeof import('next/navigation'),
)

function openInvite(code: string) {
  return Page({ params: Promise.resolve({ code }) })
}

describe('invite page', () => {
  beforeEach(() => vi.clearAllMocks())

  it('rejects a malformed invitation ID before requesting a preview', async () => {
    await expect(openInvite('id-abc')).rejects.toThrow('not found')
    expect(post).not.toHaveBeenCalled()
  })

  it('keeps an ID link private when the preview is unavailable', async () => {
    post.mockResolvedValueOnce({ name: null })
    await expect(openInvite(`id-${crypto.randomUUID()}`)).rejects.toThrow('not found')
    expect(post).toHaveBeenCalledOnce()
  })

  it('redirects to login if the session expires before preview', async () => {
    post.mockRejectedValueOnce(new ApiError('Unauthorized', 401))
    await expect(openInvite('abc')).rejects.toThrow('/login?next=/communities/invite/abc')
    expect(captureException).not.toHaveBeenCalled()
  })

  it.each([
    [429, 0],
    [503, 1],
  ])('allows redemption without a name after a %i preview failure', async (status, reports) => {
    const error = new ApiError('Preview unavailable', status)
    post.mockRejectedValueOnce(error)
    redeem.mockResolvedValueOnce({ community_invite: { community_id: 'club' } })
    render(await openInvite('abc'))
    fireEvent.click(screen.getByRole('button', { name: 'Accept Invite' }))
    await waitFor(() => expect(push).toHaveBeenCalledWith('/communities/club'))
    expect(redeem).toHaveBeenCalledWith('abc')
    expect(captureException).toHaveBeenCalledTimes(reports)
  })
})

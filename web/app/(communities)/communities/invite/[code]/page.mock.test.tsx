import '@/test-helpers/components/path-breadcrumbs.mock-support'
import '@/test-helpers/i18n/mock-json-messages'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import Page from './page'

const { preview, redeem, push, refresh } = vi.hoisted(() => ({
  preview: vi.fn<VitestLooseMock>(),
  redeem: vi.fn<VitestLooseMock>(),
  refresh: vi.fn<VitestLooseMock>(),
  push: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: vi.fn<VitestLooseMock>().mockResolvedValue({ id: 'recipient' }),
}))
vi.mock(import('@/lib/api/server/community-invite'), () => ({ previewCommunityInvite: preview }))
vi.mock(import('@/lib/api/client'), () => ({
  redeemInviteCode: redeem,
  decideCommunityInvite: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/components/page-with-aside'), () => ({
  PageWithAside: ({ children }) => <main>{children}</main>,
}))
vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ push, refresh }),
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
    expect(preview).not.toHaveBeenCalled()
  })

  it('returns not found for an ID link after a successful empty preview', async () => {
    preview.mockResolvedValueOnce({ name: null })
    await expect(openInvite(`id-${crypto.randomUUID()}`)).rejects.toThrow('not found')
    expect(preview).toHaveBeenCalledOnce()
  })

  it('keeps an ID link private and offers a retry when the preview fails', async () => {
    preview.mockResolvedValueOnce(null)
    render(await openInvite(`id-${crypto.randomUUID()}`))
    expect(screen.getByRole('heading')).toHaveTextContent('The invitation could not be loaded.')
    const retry = screen.getByRole('button')
    expect(retry).toHaveAccessibleName('Try again')
    fireEvent.click(retry)
    expect(refresh).toHaveBeenCalledOnce()
    expect(redeem).not.toHaveBeenCalled()
  })

  it.each([{ name: null }, null])('allows redemption by code with preview %j', async result => {
    preview.mockResolvedValueOnce(result)
    redeem.mockResolvedValueOnce({ community_invite: { community_id: 'club' } })
    render(await openInvite('abc'))
    fireEvent.click(screen.getByRole('button', { name: 'Accept Invite' }))
    await waitFor(() => expect(push).toHaveBeenCalledWith('/communities/club'))
    expect(redeem).toHaveBeenCalledWith('abc')
  })
})

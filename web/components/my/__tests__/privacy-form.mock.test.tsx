import '@/test-helpers/i18n/mock-json-messages'
import { ApiError } from '@vouchington/api-client'
import PrivacyPage from '@/app/(my)/my/privacy/page'
import { getMyEvalKeys } from '@/lib/api/server/api-keys'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PrivacyForm } from '../privacy-form'
import { updateMyUser } from '@/lib/api/client/users'
import type { User } from '@/types/user'

const refresh = vi.hoisted(() => vi.fn<() => void>())
vi.mock(import('next/navigation'), async importOriginal => ({
  ...(await importOriginal()),
  usePathname: () => '/my/privacy',
  useRouter: () => ({
    bfcacheId: 'privacy',
    refresh,
    back: vi.fn<() => void>(),
    forward: vi.fn<() => void>(),
    push: vi.fn<() => void>(),
    replace: vi.fn<() => void>(),
    prefetch: vi.fn<() => void>(),
  }),
}))
vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: vi.fn<typeof getCurrentUser>(),
}))
vi.mock(import('@/lib/api/server/api-keys'), () => ({
  getMyEvalKeys: vi.fn<typeof getMyEvalKeys>(),
}))

const defaultUser = { id: 'user-1' } as User

const { mockOnError, mockOnSuccess } = vi.hoisted(() => ({
  mockOnError: vi.fn<VitestLooseMock>(),
  mockOnSuccess: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/users'), () => ({
  updateMyUser: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/on-error'), () => ({
  default: mockOnError,
  onSuccess: mockOnSuccess,
}))

vi.mock(
  import('../privacy-form/visibility-sections'),
  () =>
    ({
      ActivityVisibilitySection: ({
        pending,
        onChange,
        settings,
      }: {
        onChange: (field: string, value: string) => void
        pending: Set<string>
        settings: { follows_visibility: string }
      }) => (
        <div>
          <span>Follows visibility: {settings.follows_visibility}</span>
          <button
            type='button'
            disabled={pending.has('follows_visibility')}
            onClick={() => onChange('follows_visibility', 'nobody')}
          >
            Change follows visibility
          </button>
          <button
            type='button'
            disabled={pending.has('shares_visibility')}
            onClick={() => onChange('shares_visibility', 'everyone')}
          >
            Make shares public
          </button>
        </div>
      ),
      ProfileVisibilitySection: () => <section>Profile visibility</section>,
      MessagingSection: () => <section>Messaging</section>,
    }) as unknown as typeof import('../privacy-form/visibility-sections'),
)

vi.mock(import('../privacy-form/post-defaults-section'), () => ({
  PostDefaultsSection: () => <section>Post defaults</section>,
}))

vi.mock(import('../privacy-form/privacy-toggles'), () => ({
  PrivacyToggles: ({
    onMarketingChange,
    onRestrictProcessingChange,
  }: {
    onMarketingChange: (enabled: boolean) => void
    onRestrictProcessingChange: (enabled: boolean) => void
  }) => (
    <div>
      <button
        type='button'
        onClick={() => onMarketingChange(true)}
      >
        Enable marketing
      </button>
      <button
        type='button'
        onClick={() => onRestrictProcessingChange(true)}
      >
        Restrict processing
      </button>
    </div>
  ),
}))

describe('PrivacyForm', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockOnError.mockReturnValue('Failed to update privacy setting')
    vi.mocked(updateMyUser).mockResolvedValue({
      user: { account_type: null, id: 'user-1', roles: [] },
    })
  })

  it.each([
    ['everyone', true, 'nobody'],
    ['everyone', false, 'everyone'],
    ['followers', true, 'followers'],
    ['followers', false, 'followers'],
  ] as const)(
    'keeps the pending edit across a %s refresh and settles success=%s to %s',
    async (refreshed, success, expected) => {
      const patch = Promise.withResolvers<Awaited<ReturnType<typeof updateMyUser>>>()
      vi.mocked(updateMyUser).mockReturnValueOnce(patch.promise)
      const { rerender } = render(<PrivacyForm initialUser={defaultUser} />)
      const button = () => screen.getByRole('button', { name: 'Change follows visibility' })
      fireEvent.click(button())
      rerender(
        <PrivacyForm
          initialUser={{ ...defaultUser, follows_visibility: refreshed, likes_visibility: 'users' }}
        />,
      )
      expect(button()).toBeDisabled()
      expect(screen.getByText('Follows visibility: nobody')).toBeInTheDocument()
      await act(async () => {
        if (success) patch.resolve({ user: { account_type: null, id: defaultUser.id, roles: [] } })
        else patch.reject(new Error('offline'))
      })
      expect(button()).toBeEnabled()
      expect(screen.getByText(`Follows visibility: ${expected}`)).toBeInTheDocument()
    },
  )

  it('keeps privacy updates usable and offers retry after the optional key read fails', async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(defaultUser)
    vi.mocked(getMyEvalKeys).mockRejectedValueOnce(new Error('offline'))
    const page = await PrivacyPage()
    await act(async () => {
      render(page)
    })
    const retry = await screen.findByRole('button', { name: /Couldn’t load personal eval keys/ })
    fireEvent.click(screen.getByRole('button', { name: 'Change follows visibility' }))
    await waitFor(() =>
      expect(updateMyUser).toHaveBeenCalledWith('user-1', { follows_visibility: 'nobody' }),
    )
    fireEvent.click(retry)
    expect(refresh).toHaveBeenCalledOnce()
  })

  it('refreshes this tab’s share audience only once the privacy update succeeds', async () => {
    const patch = Promise.withResolvers<Awaited<ReturnType<typeof updateMyUser>>>()
    vi.mocked(updateMyUser).mockReturnValueOnce(patch.promise)
    const user = { ...defaultUser, shares_visibility: 'followers' as const }
    render(<PrivacyForm initialUser={user} />)
    fireEvent.click(screen.getByRole('button', { name: 'Make shares public' }))
    expect(updateMyUser).toHaveBeenCalledWith(user.id, { shares_visibility: 'everyone' })
    expect(refresh).not.toHaveBeenCalled()
    await act(async () => {
      patch.resolve({ user: { account_type: null, id: user.id, roles: [] } })
    })
    expect(refresh).toHaveBeenCalledOnce()
  })

  it('rechecks the audience when the response may have been lost', async () => {
    vi.mocked(updateMyUser).mockRejectedValueOnce(new Error('offline'))
    render(<PrivacyForm initialUser={{ ...defaultUser, shares_visibility: 'followers' }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Make shares public' }))
    await waitFor(() => expect(mockOnError).toHaveBeenCalledOnce())
    expect(refresh).toHaveBeenCalledOnce()
  })

  it('keeps the previous share audience after a refused update', async () => {
    vi.mocked(updateMyUser).mockRejectedValueOnce(new ApiError('Forbidden', 403))
    render(<PrivacyForm initialUser={{ ...defaultUser, shares_visibility: 'followers' }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Make shares public' }))
    await waitFor(() => expect(mockOnError).toHaveBeenCalledOnce())
    expect(refresh).not.toHaveBeenCalled()
  })

  it('updates string privacy settings for the current user', async () => {
    render(<PrivacyForm initialUser={defaultUser} />)

    fireEvent.click(screen.getByRole('button', { name: 'Change follows visibility' }))

    await waitFor(() =>
      expect(updateMyUser).toHaveBeenCalledWith('user-1', { follows_visibility: 'nobody' }),
    )
    expect(mockOnSuccess).toHaveBeenCalledWith('Privacy setting updated')
  })

  it('updates marketing and processing toggles for the current user', async () => {
    render(<PrivacyForm initialUser={defaultUser} />)

    fireEvent.click(screen.getByRole('button', { name: 'Enable marketing' }))
    await waitFor(() =>
      expect(updateMyUser).toHaveBeenCalledWith('user-1', {
        should_receive_third_party_marketing: true,
      }),
    )

    fireEvent.click(screen.getByRole('button', { name: 'Restrict processing' }))
    await waitFor(() =>
      expect(updateMyUser).toHaveBeenCalledWith('user-1', { processing_restricted_at: true }),
    )
  })

  it('reports and rolls back failed privacy setting updates', async () => {
    const user = { id: 'user-1', follows_visibility: 'everyone' } as User
    vi.mocked(updateMyUser).mockRejectedValueOnce(new Error('network'))
    render(<PrivacyForm initialUser={user} />)

    fireEvent.click(screen.getByRole('button', { name: 'Change follows visibility' }))

    await waitFor(() =>
      expect(mockOnError).toHaveBeenCalledWith(expect.any(Error), {
        fallback: 'Failed to update privacy setting',
        tags: { form: 'my-privacy', field: 'follows_visibility' },
      }),
    )
    expect(screen.getByText('Follows visibility: everyone')).toBeInTheDocument()
  })

  it('reports failed marketing consent updates', async () => {
    vi.mocked(updateMyUser).mockRejectedValueOnce(new Error('network'))
    render(<PrivacyForm initialUser={defaultUser} />)

    fireEvent.click(screen.getByRole('button', { name: 'Enable marketing' }))

    await waitFor(() =>
      expect(mockOnError).toHaveBeenCalledWith(expect.any(Error), {
        fallback: 'Failed to update privacy setting',
        tags: { form: 'my-privacy', field: 'should_receive_third_party_marketing' },
      }),
    )
  })

  it('reports failed restrict processing updates', async () => {
    vi.mocked(updateMyUser).mockRejectedValueOnce(new Error('network'))
    render(<PrivacyForm initialUser={defaultUser} />)

    fireEvent.click(screen.getByRole('button', { name: 'Restrict processing' }))

    await waitFor(() =>
      expect(mockOnError).toHaveBeenCalledWith(expect.any(Error), {
        fallback: 'Failed to update privacy setting',
        tags: { form: 'my-privacy', field: 'processing_restricted_at' },
      }),
    )
  })
})

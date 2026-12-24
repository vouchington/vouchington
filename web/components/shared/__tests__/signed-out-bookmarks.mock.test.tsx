import { act, fireEvent, render, screen } from '@testing-library/react'
import { toast } from 'sonner'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@vouchington/api-client'
import { FollowButton } from '@/components/shared/follow-button'
import { HideButton } from '@/components/shared/hide-button'
import { SaveButton } from '@/components/shared/save-button'
import { bookmarkEntity } from '@/lib/api/client/bookmarks'
import { AuthProvider } from '@/lib/auth/auth-provider'
import { ErrorMessages } from '@/lib/i18n/error-messages'

vi.mock(import('@/lib/api/client/bookmarks'), async importOriginal => ({
  ...(await importOriginal()),
  bookmarkEntity: vi.fn<VitestLooseMock>(),
}))

describe('bookmark buttons after the session has ended', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it.each([
    [
      'Follow',
      <FollowButton
        key='follow'
        entityType='topic'
        entityId='topic-1'
        isFollowing={false}
      />,
    ],
    [
      'Save',
      <SaveButton
        key='save'
        entityType='post'
        entityId='post-1'
      />,
    ],
    [
      'Hide',
      <HideButton
        key='hide'
        entityType='post'
        entityId='post-1'
      />,
    ],
  ])('offers to sign in again on %s', async (name, button) => {
    const showError = vi.spyOn(toast, 'error')
    vi.mocked(bookmarkEntity).mockRejectedValue(
      new ApiError('Unauthorized', 401, { code: 'AUTH_REQUIRED' }),
    )
    render(
      <AuthProvider initialUser={{ id: 'user-1', roles: [], account_type: null }}>
        <ErrorMessages />
        {button}
      </AuthProvider>,
    )

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: new RegExp(name) }))
    })

    expect(showError).toHaveBeenCalledExactlyOnceWith(
      'You are signed out. Sign in from another tab, then try again here.',
      expect.objectContaining({ action: expect.anything() }),
    )
  })
})

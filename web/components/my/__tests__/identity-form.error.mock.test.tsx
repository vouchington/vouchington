import type { ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { navMockModule } from '@/test-helpers/next-navigation-mock'

vi.mock(import('next/navigation'), () => navMockModule)

vi.mock(import('@/lib/api/client'), () => ({
  updateMyIdentity: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/components/shared/image-upload-button'), () => ({
  ImageUploadButton: ({ onUploaded }: { onUploaded?: (id: string, file: File) => void }) => (
    <button
      type='button'
      onClick={() => onUploaded?.('img-1', new File(['image'], 'image.png', { type: 'image/png' }))}
    >
      Upload image
    </button>
  ),
}))

vi.mock(import('@/components/shared/user-avatar'), () => ({
  UserAvatar: () => <div />,
}))

vi.mock(
  import('@/components/ui/select'),
  () =>
    ({
      Select: ({
        children,
        onValueChange,
        value,
      }: {
        children: ReactNode
        onValueChange?: (value: string) => void
        value?: string
      }) => (
        <select
          aria-label='display-name-source'
          value={value}
          onChange={event => onValueChange?.(event.target.value)}
        >
          {children}
        </select>
      ),
      SelectContent: ({ children }: { children: ReactNode }) => children,
      SelectItem: ({ children, value }: { children: ReactNode; value: string }) => (
        <option value={value}>{children}</option>
      ),
      SelectTrigger: ({ children }: { children: ReactNode }) => children,
      SelectValue: () => null,
    }) as unknown as typeof import('@/components/ui/select'),
)

const { toastMock } = vi.hoisted(() => {
  const mock = Object.assign(vi.fn<VitestLooseMock>(), {
    error: vi.fn<VitestLooseMock>(),
    success: vi.fn<VitestLooseMock>(),
  })
  return { toastMock: mock }
})

vi.mock(
  import('sonner'),
  () =>
    ({
      toast: toastMock,
    }) as unknown as typeof import('sonner'),
)

vi.mock(import('@/lib/on-error'), () => ({
  default: (
    err: unknown,
    options: { fallback: string; displayMessageByCode?: Record<string, string> },
  ) => {
    const code =
      err && typeof err === 'object' && 'code' in err && typeof err.code === 'string'
        ? err.code
        : undefined
    const message = (code && options.displayMessageByCode?.[code]) ?? options.fallback
    toastMock.error(message)
    return message
  },
  onSuccess: (message: string) => {
    toastMock.success(message)
  },
}))

import { IdentityForm } from '../identity-form'
import { updateMyIdentity } from '@/lib/api/client'
import { ApiError } from '@vouchington/api-client'

const mockUpdateMyIdentity = vi.mocked(updateMyIdentity)

const baseProps = {
  initialUsername: 'olduser',
  initialProfileImageId: 'img-0',
  initialUseDisplayNameFrom: 'username' as const,
  initialFacebookAccount: null,
  hasOAuthAccount: false,
}

describe('IdentityForm error handling', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('rejects UUID usernames via skipSentry onError fallback', async () => {
    render(<IdentityForm {...baseProps} />)
    const input = screen.getByLabelText('Username') as HTMLInputElement
    fireEvent.change(input, { target: { value: '550e8400-e29b-41d4-a716-446655440000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save username' }))

    await waitFor(() => {
      expect(toastMock.error).toHaveBeenCalledWith('Username cannot be a UUID')
    })
  })

  it('reports username update failures via onError fallback', async () => {
    mockUpdateMyIdentity.mockRejectedValueOnce(new Error('Update failed'))

    render(<IdentityForm {...baseProps} />)
    const input = screen.getByLabelText('Username') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'newuser' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save username' }))

    await waitFor(() => {
      expect(toastMock.error).toHaveBeenCalledWith('Failed to update username')
    })
  })

  it('explains that a username is reserved', async () => {
    mockUpdateMyIdentity.mockRejectedValueOnce(
      new ApiError('This username is reserved', 422, { code: 'USERNAME_RESERVED' }),
    )

    render(<IdentityForm {...baseProps} />)
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'admin' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save username' }))

    await waitFor(() => {
      expect(toastMock.error).toHaveBeenCalledWith(
        'This username is reserved for Vouchington staff. Choose a different one.',
      )
    })
  })

  it('reports remove-image failures via onError fallback', async () => {
    mockUpdateMyIdentity.mockRejectedValueOnce(new Error('Remove failed'))

    render(<IdentityForm {...baseProps} />)
    fireEvent.click(screen.getByRole('button', { name: /remove image/i }))

    await waitFor(() => {
      expect(toastMock.error).toHaveBeenCalledWith('Failed to remove profile image')
    })
  })

  it('reports image upload failures via onError fallback', async () => {
    mockUpdateMyIdentity.mockRejectedValueOnce(new Error('Upload failed'))

    render(<IdentityForm {...baseProps} />)
    fireEvent.click(screen.getByRole('button', { name: 'Upload image' }))

    await waitFor(() => {
      expect(toastMock.error).toHaveBeenCalledWith('Failed to update profile image')
    })
  })

  it('explains to wait when the image is still being processed', async () => {
    mockUpdateMyIdentity.mockRejectedValueOnce(
      new ApiError('Image is not ready for a public surface', 409, {
        code: 'IMAGE_NOT_READY',
      }),
    )

    render(<IdentityForm {...baseProps} />)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Upload image' }))
    })

    expect(toastMock.error).toHaveBeenCalledWith(
      'This image is still being processed. Wait a moment and try again.',
    )
  })

  it('explains how to recover when an image placement limit is reached', async () => {
    mockUpdateMyIdentity.mockRejectedValueOnce(
      new ApiError('Image placement limit reached', 409, {
        code: 'IMAGE_PLACEMENT_LIMIT_REACHED',
      }),
    )

    render(<IdentityForm {...baseProps} />)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Upload image' }))
    })

    expect(toastMock.error).toHaveBeenCalledWith(
      'This image is already used in many places. Remove it from another profile, topic, community, or post before adding it here.',
    )
  })

  it('emits onSuccess on successful image upload', async () => {
    mockUpdateMyIdentity.mockResolvedValueOnce({} as never)

    render(<IdentityForm {...baseProps} />)
    fireEvent.click(screen.getByRole('button', { name: 'Upload image' }))

    await waitFor(() => {
      expect(toastMock.success).toHaveBeenCalledWith('Profile image updated')
    })
  })

  it('emits onSuccess on successful remove image', async () => {
    mockUpdateMyIdentity.mockResolvedValueOnce({} as never)

    render(<IdentityForm {...baseProps} />)
    fireEvent.click(screen.getByRole('button', { name: /remove image/i }))

    await waitFor(() => {
      expect(toastMock.success).toHaveBeenCalledWith('Profile image removed')
    })
  })

  it('emits onSuccess on display-name-source change', async () => {
    mockUpdateMyIdentity.mockResolvedValueOnce({} as never)

    render(
      <IdentityForm
        {...baseProps}
        initialFacebookAccount={{ id: 'fb-1', display_name: 'Test', email: null } as never}
      />,
    )
    const select = screen.getByLabelText('display-name-source') as HTMLSelectElement
    fireEvent.change(select, { target: { value: 'facebook' } })

    await waitFor(() => {
      expect(toastMock.success).toHaveBeenCalledWith('Display name source updated')
    })
  })

  it('reports display-name-source update failures via onError fallback', async () => {
    mockUpdateMyIdentity.mockRejectedValueOnce(new Error('Source failed'))

    render(
      <IdentityForm
        {...baseProps}
        initialFacebookAccount={{ id: 'fb-1', display_name: 'Test', email: null } as never}
      />,
    )
    const select = screen.getByLabelText('display-name-source') as HTMLSelectElement
    fireEvent.change(select, { target: { value: 'facebook' } })

    await waitFor(() => {
      expect(toastMock.error).toHaveBeenCalledWith('Failed to update display name source')
    })
  })
})

import '@/test-helpers/next-navigation.mock-support'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

vi.mock(import('@/lib/api/client'), () => ({
  updateMyProfile: vi.fn<VitestLooseMock>(),
}))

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
  default: (_err: unknown, options: { fallback: string }) => {
    toastMock.error(options.fallback)
    return options.fallback
  },
  onSuccess: (message: string) => {
    toastMock.success(message)
  },
}))

import { ProfileForm } from '../profile-form'
import { updateMyProfile } from '@/lib/api/client'

const mockUpdateMyProfile = vi.mocked(updateMyProfile)

describe('ProfileForm error handling', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('reports submit failures via onError fallback', async () => {
    mockUpdateMyProfile.mockRejectedValueOnce(new Error('Update failed'))

    render(<ProfileForm initialMarkdown='hello' />)
    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }))

    await waitFor(() => {
      expect(toastMock.error).toHaveBeenCalledWith('Failed to update profile')
    })
  })

  it('locks the text while it saves and keeps it after a failure', async () => {
    const save = Promise.withResolvers<never>()
    mockUpdateMyProfile.mockReturnValueOnce(save.promise)
    render(<ProfileForm initialMarkdown='hello' />)
    const about = screen.getByRole('textbox')
    fireEvent.change(about, { target: { value: 'Typed before saving' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }))

    expect(about).toBeDisabled()

    save.reject(new Error('Update failed'))
    await waitFor(() => expect(about).toBeEnabled())
    expect(about).toHaveValue('Typed before saving')
  })
})

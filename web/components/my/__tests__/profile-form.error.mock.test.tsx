import { ApiError } from '@vouchington/api-client'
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

  it('does not submit an unchanged biography, even through a direct form submit', () => {
    render(<ProfileForm initialMarkdown='Old biography' />)
    const about = screen.getByRole('textbox')
    const save = screen.getByRole('button', { name: 'Save profile' })
    expect(save).toHaveAttribute('aria-disabled', 'true')
    fireEvent.change(about, { target: { value: 'Draft' } })
    expect(save).toHaveAttribute('aria-disabled', 'false')
    fireEvent.change(about, { target: { value: 'Old biography' } })
    expect(save).toHaveAttribute('aria-disabled', 'true')
    fireEvent.submit(about.closest('form')!)
    expect(mockUpdateMyProfile).not.toHaveBeenCalled()
  })

  it('allows correcting an uncertain save back to the original text', async () => {
    mockUpdateMyProfile.mockRejectedValueOnce(new Error('Update failed'))

    render(<ProfileForm initialMarkdown='hello' />)
    const about = screen.getByRole('textbox')
    const save = screen.getByRole('button', { name: 'Save profile' })
    fireEvent.change(about, { target: { value: 'Unconfirmed' } })
    fireEvent.click(save)

    await waitFor(() => {
      expect(toastMock.error).toHaveBeenCalledWith('Failed to update profile')
    })
    fireEvent.change(about, { target: { value: 'hello' } })
    fireEvent.click(save)
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Profile updated'))
    expect(mockUpdateMyProfile).toHaveBeenLastCalledWith({ markdown: 'hello' })
    expect(save).toHaveAttribute('aria-disabled', 'true')
  })

  it('still recognizes the original text after a validation refusal', async () => {
    mockUpdateMyProfile.mockRejectedValueOnce(new ApiError('Invalid biography', 422))
    render(<ProfileForm initialMarkdown='hello' />)
    const about = screen.getByRole('textbox')
    const save = screen.getByRole('button', { name: 'Save profile' })
    fireEvent.change(about, { target: { value: 'Rejected' } })
    fireEvent.click(save)
    await waitFor(() => expect(about).toBeEnabled())
    fireEvent.change(about, { target: { value: 'hello' } })
    expect(save).toHaveAttribute('aria-disabled', 'true')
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

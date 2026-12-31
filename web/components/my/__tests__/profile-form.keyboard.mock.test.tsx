import '@/test-helpers/next-navigation.mock-support'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expectTextareaCmdEnterSubmits } from '@/test-helpers/form-keyboard'
import { BusyButtonFocus } from '@/lib/focus/busy-button-focus'
import { ProfileForm } from '../profile-form'

vi.mock(
  import('sonner'),
  () =>
    ({
      toast: {
        success: vi.fn<VitestLooseMock>(),
        error: vi.fn<VitestLooseMock>(),
        info: vi.fn<VitestLooseMock>(),
      },
    }) as unknown as typeof import('sonner'),
)

vi.mock(import('@/lib/api/client'), () => ({
  updateMyProfile: vi.fn<VitestLooseMock>(),
}))

import { updateMyProfile } from '@/lib/api/client'

const mockUpdateMyProfile = vi.mocked(updateMyProfile)

describe('ProfileForm keyboard submit', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mockUpdateMyProfile.mockResolvedValue(undefined as never)
  })

  it('returns keyboard focus to Save after the profile becomes clean', async () => {
    const request = Promise.withResolvers<Awaited<ReturnType<typeof updateMyProfile>>>()
    mockUpdateMyProfile.mockReturnValueOnce(request.promise)
    render(
      <>
        <BusyButtonFocus />
        <ProfileForm initialMarkdown='hello' />
      </>,
    )
    fireEvent.change(screen.getByLabelText('About (Markdown)'), { target: { value: 'edited' } })
    const save = screen.getByRole('button', { name: 'Save profile' })
    save.focus()
    fireEvent.keyDown(save, { key: 'Enter' })
    fireEvent.click(save)
    expect(save).toBeDisabled()
    save.blur()
    request.resolve(undefined as never)
    await waitFor(() => expect(save).toHaveFocus())
    expect(save).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(save)
    expect(mockUpdateMyProfile).toHaveBeenCalledTimes(1)
  })

  it('Cmd+Enter and Ctrl+Enter in the textarea call updateMyProfile; plain Enter does not', async () => {
    render(<ProfileForm initialMarkdown='hello' />)
    const textarea = screen.getByLabelText('About (Markdown)') as HTMLTextAreaElement
    fireEvent.change(textarea, { target: { value: 'edited' } })
    expectTextareaCmdEnterSubmits({ textarea, onSubmit: mockUpdateMyProfile })
    await waitFor(() => expect(textarea).toBeEnabled())
  })
})

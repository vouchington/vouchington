import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { asksThenStays, renderWithSiteLink } from '@/test-helpers/unsaved-changes'
import { updateMyProfile } from '@/lib/api/client'
import { ProfileForm } from '../profile-form'

vi.mock(import('next/navigation'), () => navMockModule)
vi.mock(import('@/lib/api/client'), () => ({ updateMyProfile: vi.fn<VitestLooseMock>() }))

describe('ProfileForm with an unsaved bio', () => {
  it('asks until the bio matches the saved one', async () => {
    vi.mocked(updateMyProfile)
      .mockRejectedValueOnce(new Error('unavailable'))
      .mockResolvedValue({} as never)
    renderWithSiteLink(<ProfileForm initialMarkdown='hello' />)
    const bio = screen.getByRole('textbox')
    const type = (value: string) => fireEvent.change(bio, { target: { value } })
    expect(asksThenStays()).toBe(false)
    type('new bio')
    expect(asksThenStays()).toBe(true)
    type('hello')
    expect(asksThenStays()).toBe(false)
    type('new bio')
    const save = screen.getByRole('button', { name: 'Save profile' })
    fireEvent.click(save)
    await waitFor(() => expect(save).toBeEnabled())
    expect(asksThenStays()).toBe(true)
    await act(async () => {
      fireEvent.click(save)
    })
    expect(asksThenStays()).toBe(false)
  })
})

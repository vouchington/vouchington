import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { asksThenStays, renderWithSiteLink } from '@/test-helpers/unsaved-changes'
import { ModmailThreadComposeForm } from '../modmail-thread-compose-form'

const { send } = vi.hoisted(() => ({ send: vi.fn<VitestLooseMock>() }))
vi.mock(import('next/navigation'), () => navMockModule)
vi.mock(import('@/lib/api/client/modmail'), () => ({
  sendModmailMessage: send,
  getModmailThreadClient: vi.fn<VitestLooseMock>(),
}))

describe('ModmailThreadComposeForm with unsent text', () => {
  const onSent = vi.fn<() => Promise<void>>()
  beforeEach(() => {
    vi.resetAllMocks()
    renderWithSiteLink(
      <ModmailThreadComposeForm
        communitySlug='cards'
        threadId='thread'
        resolved={false}
        onResolved={vi.fn<() => Promise<void>>()}
        onSent={onSent}
      />,
    )
  })

  const input = () => screen.getByRole('textbox')
  const type = (value: string) => fireEvent.change(input(), { target: { value } })

  it('asks while the idle box holds text', () => {
    expect(asksThenStays()).toBe(false)
    type('A question')
    expect(asksThenStays()).toBe(true)
    type('  ')
    expect(asksThenStays()).toBe(false)
  })

  it('stops asking once the reply is sent', async () => {
    const request = Promise.withResolvers<unknown>()
    send.mockReturnValue(request.promise)
    const refresh = Promise.withResolvers<void>()
    onSent.mockReturnValue(refresh.promise)
    type('A question')
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(input()).toHaveValue('')
    expect(asksThenStays()).toBe(true)
    await act(async () => {
      request.resolve({ message: { id: 'sent', body_text: 'A question' } })
    })
    expect(onSent).toHaveBeenCalledOnce()
    expect(asksThenStays()).toBe(false)
    refresh.resolve()
    await waitFor(() => expect(input()).not.toHaveAttribute('readonly'))
    expect(input()).toHaveValue('')
    expect(asksThenStays()).toBe(false)
  })

  it('keeps asking when sending fails', async () => {
    const request = Promise.withResolvers<unknown>()
    send.mockReturnValue(request.promise)
    type('A question')
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(input()).toHaveValue('')
    expect(asksThenStays()).toBe(true)
    request.reject(new Error('offline'))
    await waitFor(() => expect(input()).toHaveValue('A question'))
    expect(asksThenStays()).toBe(true)
  })
})

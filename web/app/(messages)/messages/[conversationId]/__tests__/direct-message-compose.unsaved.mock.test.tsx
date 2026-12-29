import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { asksThenStays, renderWithSiteLink, typeInto } from '@/test-helpers/unsaved-changes'
import { DirectMessageComposeForm } from '../direct-message-compose-form'

const { send } = vi.hoisted(() => ({ send: vi.fn<VitestLooseMock>() }))
vi.mock(import('next/navigation'), () => navMockModule)
vi.mock(import('@/lib/api/client/messages'), () => ({
  sendDirectMessage: send,
  getActiveParticipants: vi.fn<VitestLooseMock>(),
}))

const box = 'Direct message'

describe('DirectMessageComposeForm with unsent text', () => {
  const onSent = vi.fn<() => Promise<void>>()
  beforeEach(() => {
    vi.resetAllMocks()
    renderWithSiteLink(
      <DirectMessageComposeForm
        onSent={onSent}
        conversationId='group'
        currentUserId='sender'
        recipientIds={['recipient']}
        setMessages={vi.fn<VitestLooseMock>()}
        onParticipantsChange={vi.fn<VitestLooseMock>()}
      />,
    )
  })

  it('asks while the idle box holds text', () => {
    expect(asksThenStays()).toBe(false)
    typeInto(box, 'See you')
    expect(asksThenStays()).toBe(true)
    typeInto(box, '  ')
    expect(asksThenStays()).toBe(false)
  })

  it('stops asking once the message is sent', async () => {
    const request = Promise.withResolvers<unknown>()
    send.mockReturnValue(request.promise)
    const refresh = Promise.withResolvers<void>()
    onSent.mockReturnValue(refresh.promise)
    typeInto(box, 'See you')
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(screen.getByLabelText(box)).toHaveValue('')
    expect(asksThenStays()).toBe(true)
    await act(async () => {
      request.resolve({ message: { id: 'sent', body_text: 'See you' } })
    })
    expect(onSent).toHaveBeenCalledOnce()
    expect(asksThenStays()).toBe(false)
    refresh.resolve()
    await waitFor(() => expect(screen.getByLabelText(box)).not.toHaveAttribute('readonly'))
    expect(screen.getByLabelText(box)).toHaveValue('')
    expect(asksThenStays()).toBe(false)
  })

  it('keeps asking when sending fails', async () => {
    const request = Promise.withResolvers<unknown>()
    send.mockReturnValue(request.promise)
    typeInto(box, 'See you')
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(screen.getByLabelText(box)).toHaveValue('')
    expect(asksThenStays()).toBe(true)
    request.reject(new Error('offline'))
    await waitFor(() => expect(screen.getByLabelText(box)).toHaveValue('See you'))
    expect(asksThenStays()).toBe(true)
  })
})

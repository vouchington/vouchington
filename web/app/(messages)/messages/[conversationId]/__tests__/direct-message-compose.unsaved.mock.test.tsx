import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { fireEvent, screen, waitFor } from '@testing-library/react'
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
  beforeEach(() => {
    vi.resetAllMocks()
    renderWithSiteLink(
      <DirectMessageComposeForm
        onSent={vi.fn<() => Promise<void>>().mockResolvedValue(undefined)}
        conversationId='group'
        currentUserId='sender'
        recipientIds={['recipient']}
        setMessages={vi.fn<VitestLooseMock>()}
        onParticipantsChange={vi.fn<VitestLooseMock>()}
      />,
    )
  })

  it('asks only while the box holds text', () => {
    expect(asksThenStays()).toBe(false)
    typeInto(box, 'See you')
    expect(asksThenStays()).toBe(true)
    typeInto(box, '  ')
    expect(asksThenStays()).toBe(false)
  })

  it('stops asking once the message is sent', async () => {
    send.mockResolvedValue({ message: { id: 'sent', body_text: 'See you' } })
    typeInto(box, 'See you')
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(screen.getByLabelText(box)).not.toHaveAttribute('readonly'))
    expect(screen.getByLabelText(box)).toHaveValue('')
    expect(asksThenStays()).toBe(false)
  })

  it('keeps asking when sending fails', async () => {
    send.mockRejectedValue(new Error('offline'))
    typeInto(box, 'See you')
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(screen.getByLabelText(box)).toHaveValue('See you'))
    expect(asksThenStays()).toBe(true)
  })
})

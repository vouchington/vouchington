import { mockOnError } from '@/test-helpers/app/messages/message-clients.mock-support'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { asksThenStays, renderWithSiteLink, typeInto } from '@/test-helpers/unsaved-changes'
import { createDirectConversation, sendDirectMessage } from '@/lib/api/client/messages'
import { NewMessageClient } from '../new-message-client'

const mockNav = createNavMock()

vi.mock(import('next/navigation'), () => navMockModule)
vi.mock(import('@/lib/api/client/messages'), () => ({
  createDirectConversation: vi.fn<VitestLooseMock>(),
  sendDirectMessage: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/components/messages/recipient-picker'), () => ({
  RecipientPicker: ({ onAdd }: { onAdd: (u: never) => void }) => (
    <button
      type='button'
      onClick={() => onAdd({ id: 'u-2', username: 'alice', roles: [] } as never)}
    >
      Add alice
    </button>
  ),
}))
vi.mock(import('@/components/shared/page-header'), () => ({ PageHeader: () => <span /> }))

describe('NewMessageClient with an unsent message', () => {
  it('asks until the message is cleared or sent', async () => {
    vi.mocked(createDirectConversation).mockResolvedValue({
      conversation: { id: 'conversation-1' },
    } as never)
    vi.mocked(sendDirectMessage).mockResolvedValue({} as never)
    renderWithSiteLink(<NewMessageClient currentUserId='u-1' />)
    typeInto('Message', 'Hi')
    expect(asksThenStays()).toBe(true)
    typeInto('Message', '')
    expect(asksThenStays()).toBe(false)
    typeInto('Message', 'Hi')
    fireEvent.click(screen.getByRole('button', { name: 'Add alice' }))
    fireEvent.submit(document.querySelector('form')!)
    await waitFor(() => expect(mockNav.push).toHaveBeenCalled())
    expect(asksThenStays()).toBe(false)
    expect(mockOnError).not.toHaveBeenCalled()
  })
})

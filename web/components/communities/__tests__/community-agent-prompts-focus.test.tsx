import {
  COMMUNITY_SLUG,
  mocks,
  prompt,
  resetCommunityAgentPromptItemMocks,
} from '@/test-helpers/components/communities/community-agent-prompt-item.mock-support'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { CommunityAgentPromptsPanel } from '../community-agent-prompts-panel'

const first = prompt({ id: 'prompt-1', prompt: 'First rule' })
const second = prompt({ id: 'prompt-2', prompt: 'Second rule' })

function renderPanel(prompts = [first, second]) {
  render(
    <CommunityAgentPromptsPanel
      prompts={prompts}
      pageInfo={{ has_next_page: false, start_cursor: null, end_cursor: null }}
      communitySlug={COMMUNITY_SLUG}
    />,
  )
}

function item(text: string) {
  const element = screen
    .getByText(text)
    .closest<HTMLElement>('[data-pw="community-agent-prompt-item"]')
  return within(element!)
}

function press(button: HTMLElement) {
  button.focus()
  fireEvent.click(button)
}

describe('CommunityAgentPromptsPanel keyboard focus', () => {
  afterEach(() => {
    resetCommunityAgentPromptItemMocks()
  })

  it('moves to the text on Edit and back to Edit on Cancel', () => {
    renderPanel()
    press(item('Second rule').getByRole('button', { name: 'Edit' }))
    expect(screen.getByRole('textbox', { name: 'Edit agent prompt' })).toHaveFocus()

    press(screen.getByRole('button', { name: 'Cancel' }))
    expect(item('Second rule').getByRole('button', { name: 'Edit' })).toHaveFocus()
  })

  it('returns to Edit after a save that changes the prompt', async () => {
    mocks.updateCommunityAgentPrompt.mockResolvedValueOnce({
      community_agent_prompt: {
        ...second,
        prompt: 'Changed rule',
        updated_at: '2026-01-02T00:00:00.000Z',
      },
    })
    renderPanel()
    press(item('Second rule').getByRole('button', { name: 'Edit' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Edit agent prompt' }), {
      target: { value: 'Changed rule' },
    })
    press(screen.getByRole('button', { name: 'Save' }))

    await screen.findByText('Changed rule')
    await waitFor(() =>
      expect(item('Changed rule').getByRole('button', { name: 'Edit' })).toHaveFocus(),
    )
  })

  it('moves to the next prompt after a delete, then to the empty message', async () => {
    mocks.deleteCommunityAgentPrompt.mockResolvedValue(undefined)
    renderPanel()
    press(item('First rule').getByRole('button', { name: 'Delete' }))
    press(item('First rule').getByRole('button', { name: 'Confirm Delete' }))
    await waitFor(() => expect(screen.queryByText('First rule')).toBeNull())
    await waitFor(() =>
      expect(item('Second rule').getByRole('button', { name: 'Edit' })).toHaveFocus(),
    )

    press(item('Second rule').getByRole('button', { name: 'Delete' }))
    press(item('Second rule').getByRole('button', { name: 'Confirm Delete' }))
    await waitFor(() => expect(screen.getByText(/no agent prompts yet/i)).toHaveFocus())
  })
})

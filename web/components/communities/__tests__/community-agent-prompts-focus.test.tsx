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

function testPanel() {
  return document.querySelector<HTMLElement>('[data-pw="community-agent-prompt-test-panel"]')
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

  it('keeps the test panel and its draft when the slot is allocated', async () => {
    mocks.allocateCommunityAgentPromptSlot.mockResolvedValueOnce(undefined)
    renderPanel()
    press(item('Second rule').getByRole('button', { name: 'Test' }))
    const panel = testPanel()!
    fireEvent.change(within(panel).getByRole('textbox'), { target: { value: 'Draft to try' } })

    press(item('Second rule').getByRole('button', { name: 'Allocate' }))
    expect(await item('Second rule').findByRole('button', { name: 'Deallocate' })).toBeVisible()
    expect(within(panel).getByRole('textbox')).toHaveValue('Draft to try')
    expect(panel).toBeInTheDocument()
  })

  it('closes the test panel after a save, because its results are for the old prompt', async () => {
    mocks.updateCommunityAgentPrompt.mockResolvedValueOnce({
      community_agent_prompt: {
        ...second,
        prompt: 'Changed rule',
        updated_at: '2026-01-02T00:00:00.000Z',
      },
    })
    renderPanel()
    const row = item('Second rule')
    press(row.getByRole('button', { name: 'Test' }))
    expect(testPanel()!).toBeVisible()
    press(row.getByRole('button', { name: 'Edit' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Edit agent prompt' }), {
      target: { value: 'Changed rule' },
    })
    press(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(testPanel()).not.toBeInTheDocument())
  })

  it('keeps the test panel and its draft when a save changes only the action', async () => {
    mocks.updateCommunityAgentPrompt.mockResolvedValueOnce({
      community_agent_prompt: { ...second, automod_action: 'unpublish' },
    })
    renderPanel()
    const row = item('Second rule')
    press(row.getByRole('button', { name: 'Test' }))
    fireEvent.change(within(testPanel()!).getByRole('textbox'), {
      target: { value: 'Draft to try' },
    })
    press(row.getByRole('button', { name: 'Edit' }))
    fireEvent.click(row.getByRole('radio', { name: 'Unpublish' }))
    press(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(row.getByRole('button', { name: 'Edit' })).toHaveFocus())
    expect(within(testPanel()!).getByRole('textbox')).toHaveValue('Draft to try')
  })
})

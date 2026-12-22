import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { CommunityAgentPromptsPanel } from '@/components/communities/community-agent-prompts-panel'
import type { CommunityAgentPromptsResponseBody } from '@/types/api-responses'
import type { CommunityAgentPrompt } from '@/lib/api/client/community-agent-prompts'
import {
  clearStoryMutationFixture,
  setStoryMutationFixture,
} from '@/storybook/mocks/story-mutation-fixture'
import { communities } from '@/storybook/entities/fixtures/communities'
import { publicUsers } from '@/storybook/entities/fixtures/users'
import { StoryFrame } from '@/storybook/story-frame'

const emptyPageInfo = { has_next_page: false, start_cursor: null, end_cursor: null }

const meta = {
  title: 'Communities/Community Agent Prompts Panel',
  component: CommunityAgentPromptsPanel,
  beforeEach() {
    setStoryMutationFixture()
    return () => clearStoryMutationFixture()
  },
} satisfies Meta<typeof CommunityAgentPromptsPanel>

export default meta
type Story = StoryObj<typeof meta>

const prompt: CommunityAgentPrompt = {
  id: 'prompt-referral-filter',
  community_id: communities[0]!.id,
  created_by_id: publicUsers[0]!.id,
  agent_id: 'agent-community-mod',
  prompt:
    'Flag posts that push a credit card referral link without a personal review or application experience.',
  model_name: 'gpt-4.1-mini',
  model_provider: 'openai',
  automod_action: 'record_only',
  can_edit_text: true,
  is_slot_allocated: true,
  activated_at: '2026-04-02T15:00:00.000Z',
  deactivated_at: null,
  created_at: '2026-04-02T15:00:00.000Z',
  updated_at: '2026-05-01T12:00:00.000Z',
  deleted_at: null,
  deleted_by_id: null,
}

function PromptPanelPreview({
  communitySlug,
  prompts: initialPrompts,
  pageInfo,
}: {
  communitySlug: string
  prompts: CommunityAgentPrompt[]
  pageInfo: CommunityAgentPromptsResponseBody['page_info']
}) {
  const [prompts, setPrompts] = useState(initialPrompts)
  return (
    <StoryFrame>
      <CommunityAgentPromptsPanel
        communitySlug={communitySlug}
        prompts={prompts}
        pageInfo={pageInfo}
        onPromptCreated={created => {
          setPrompts(current =>
            current.some(item => item.id === created.id) ? current : [...current, created],
          )
        }}
        onPromptUpdated={(updated, promptId) => {
          setPrompts(current =>
            updated == null
              ? current.filter(item => item.id !== promptId)
              : current.map(item => (item.id === updated.id ? updated : item)),
          )
        }}
      />
    </StoryFrame>
  )
}

export const WithPrompt: Story = {
  args: { pageInfo: emptyPageInfo, communitySlug: communities[0]!.slug, prompts: [prompt] },
  render: args => <PromptPanelPreview {...args} />,
}

export const Empty: Story = {
  args: { pageInfo: emptyPageInfo, communitySlug: communities[0]!.slug, prompts: [] },
  render: args => <PromptPanelPreview {...args} />,
}

export const WithContinuation: Story = {
  args: {
    communitySlug: communities[0]!.slug,
    prompts: [prompt],
    pageInfo: { has_next_page: true, start_cursor: 'first-start', end_cursor: 'first-end' },
  },
  render: args => <PromptPanelPreview {...args} />,
}

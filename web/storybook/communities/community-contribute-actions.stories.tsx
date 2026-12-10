import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { CommunityContributeActions } from '@/components/communities/community-contribute-actions'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'Communities/Community Contribute Actions',
  component: CommunityContributeActions,
  args: {
    communitySlug: 'credit-cards',
    allowReviewPosts: true,
    allowExperiencePosts: true,
    contributionWait: null,
  },
  render: args => (
    <StoryFrame>
      <CommunityContributeActions {...args} />
    </StoryFrame>
  ),
} satisfies Meta<typeof CommunityContributeActions>

export default meta
type Story = StoryObj<typeof meta>

export const Open: Story = {}

export const NewAccountWaiting: Story = {
  args: { contributionWait: { kind: 'account', seconds: 4 * 86_400 } },
}

export const LimitReached: Story = {
  args: { contributionWait: { kind: 'limit', seconds: 1563 } },
}

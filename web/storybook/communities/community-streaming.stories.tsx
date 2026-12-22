import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { CommunityNavSkeleton } from '@/components/communities/community-nav-skeleton'
import { CommunityContributeActions } from '@/components/communities/community-contribute-actions'
import { TopicRowsSkeleton } from '@/components/topics/topic-section-skeletons'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'Communities/Streaming',
  component: CommunityNavSkeleton,
  decorators: [
    Story => (
      <StoryFrame>
        <Story />
      </StoryFrame>
    ),
  ],
} satisfies Meta<typeof CommunityNavSkeleton>

export default meta
type Story = StoryObj<typeof meta>
export const Navigation: Story = {}
export const List: Story = { render: () => <TopicRowsSkeleton /> }
export const ContributionPending: Story = {
  render: () => (
    <CommunityContributeActions
      communitySlug='rewards'
      allowReviewPosts
      allowExperiencePosts
      contributionWait={null}
    />
  ),
}

import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { CommunityModlogPost } from '@/components/communities/community-modlog-post'
import type { ModlogPostView } from '@/types/api-responses'

const removedPost: ModlogPostView = {
  id: '019000000000000000000000041',
  post_type: 'discussion',
  title_state: 'shown',
  title: 'Buy followers today',
  declared_language: null,
  lingua_rs_detected_language: null,
  can_open: false,
  slug: null,
  root_post_id: null,
  root_post_type: null,
  root_slug: null,
  reinstate_source_key: 'community_prompt:019000000000000000000000051',
}

const meta = {
  title: 'Communities/Community Modlog Post',
  component: CommunityModlogPost,
  args: {
    post: removedPost,
    automodRule: { rule_text: 'No advertising' },
    offersReinstate: true,
    reinstating: false,
    onReinstate: () => {},
  },
} satisfies Meta<typeof CommunityModlogPost>

export default meta
type Story = StoryObj<typeof meta>

export const Removed: Story = {}

export const Deleted: Story = {
  args: {
    post: { ...removedPost, title_state: 'deleted', title: null, reinstate_source_key: null },
    automodRule: undefined,
  },
}

import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { CommunityClassifierSlotPanel } from '@/components/communities/community-classifier-slot-panel'
import '@/storybook/mocks/client-api-instance'
import {
  clearStoryMutationFixture,
  setStoryMutationFixture,
} from '@/storybook/mocks/story-mutation-fixture'
import { StoryFrame } from '@/storybook/story-frame'
import type { CommunityClassifierSlot } from '@/types/api-responses'

const meta = {
  title: 'Communities/Community Classifier Slot Panel',
  component: CommunityClassifierSlotPanel,
  beforeEach() {
    setStoryMutationFixture()
    return () => clearStoryMutationFixture()
  },
  render: args => (
    <StoryFrame>
      <CommunityClassifierSlotPanel {...args} />
    </StoryFrame>
  ),
} satisfies Meta<typeof CommunityClassifierSlotPanel>

export default meta
type Story = StoryObj<typeof meta>

const available: CommunityClassifierSlot = {
  active: false,
  owned: false,
  limit: 2,
  used: 0,
  can_claim: true,
  can_move: false,
  can_release: false,
  blocked_reason: null,
  move_sources: [],
}
const full: CommunityClassifierSlot = {
  ...available,
  used: 2,
  can_claim: false,
  can_move: true,
  blocked_reason: 'limit_reached',
  move_sources: [
    { slug: 'travel-redemptions', name: 'Travel Redemptions' },
    {
      slug: 'international-travel-rewards-and-credit-cards',
      name: 'International Travel Rewards and Credit Cards',
    },
  ],
}

export const Available: Story = { args: { slug: 'books', slot: available } }

export const AtLimit: Story = { args: { slug: 'books', slot: full } }

export const Owned: Story = {
  args: {
    slug: 'books',
    slot: { ...available, active: true, owned: true, used: 1, can_claim: false, can_release: true },
  },
}

export const PausedAfterDowngrade: Story = {
  args: { slug: 'books', slot: { ...full, owned: true, can_release: true } },
}

export const CoveredByAnotherModerator: Story = {
  args: {
    slug: 'books',
    slot: { ...available, active: true, can_claim: false, blocked_reason: 'already_active' },
  },
}

export const MembershipRequired: Story = {
  args: {
    slug: 'books',
    slot: { ...available, limit: 0, can_claim: false, blocked_reason: 'membership_required' },
  },
}

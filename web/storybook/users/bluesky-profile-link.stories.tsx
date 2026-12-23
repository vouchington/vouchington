import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { BlueskyProfileLink } from '@/components/users/bluesky-profile-link'
import { UserProfileHeader } from '@/components/users/user-profile-header'
import { useTranslations } from '@/lib/i18n/use-translations'
import { StoryFrame } from '@/storybook/story-frame'
import type { User } from '@/types/user'

const meta = {
  title: 'Users/Bluesky Profile Link',
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const member = {
  id: '01990000-0000-7000-8000-000000000001',
  username: 'alice',
  display_account: { name: 'Alice Moreno' },
  account_type: null,
  profile_image_id: null,
  roles: [],
} as User

export const OnProfile: Story = {
  render: () => (
    <StoryFrame width='max-w-2xl'>
      <UserProfileHeader
        user={member}
        blueskyAccount={{ did: 'did:plc:abc123xyz', handle: 'alice.bsky.social' }}
      />
    </StoryFrame>
  ),
}

function LongHandleLink() {
  return (
    <BlueskyProfileLink
      account={{
        did: 'did:plc:abc123xyz',
        handle: 'a-very-long-subdomain-for-a-travel-rewards-newsletter.example.com',
      }}
      t={useTranslations()}
    />
  )
}

export const LongHandle: Story = {
  render: () => (
    <StoryFrame width='max-w-xs'>
      <LongHandleLink />
    </StoryFrame>
  ),
}

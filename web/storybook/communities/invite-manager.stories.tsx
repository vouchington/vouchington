import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import {
  clearStoryMutationFixture,
  setStoryMutationFixture,
} from '@/storybook/mocks/story-mutation-fixture'
import { InviteManager } from '@/components/communities/invite-manager'
import { InviteCodeNotice } from '@/components/communities/invite-code-notice'
import type { CommunityInvite } from '@/types/api-responses'
import type { CommunityInvitesResponseBody } from '@/types/api-responses/community-applications'
import { communities } from '@/storybook/entities/fixtures/communities'
import { page_info } from '@/storybook/entities/fixtures/shared'
import { publicUsers, storyCurrentUser } from '@/storybook/entities/fixtures/users'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'Communities/Invite Manager',
  component: InviteManager,
  beforeEach() {
    setStoryMutationFixture()
    return () => clearStoryMutationFixture()
  },
} satisfies Meta<typeof InviteManager>

export default meta
type Story = StoryObj<typeof meta>

const pendingInvite: CommunityInvite = {
  __entity_type: 'community_invite',
  id: 'invite-alex',
  community_id: communities[0]!.id,
  invited_user_id: publicUsers[0]!.id,
  invited_email: null,
  invited_by_id: storyCurrentUser.id,
  accepted_at: null,
  accepted_by_id: null,
  declined_at: null,
  revoked_at: null,
  created_at: '2026-05-24T00:00:00.000Z',
}

const withInvite: CommunityInvitesResponseBody = {
  results: [{ __entity_type: 'community_invite', id: pendingInvite.id }],
  page_info,
  users: { [publicUsers[0]!.id]: publicUsers[0]! },
  community_invites: { [pendingInvite.id]: pendingInvite },
}

const emptyInvites: CommunityInvitesResponseBody = {
  results: [],
  page_info,
  users: {},
  community_invites: {},
}

function InvitePreview({
  communitySlug,
  data: initialData,
}: {
  communitySlug: string
  data: CommunityInvitesResponseBody
}) {
  const [data, setData] = useState(initialData)
  return (
    <StoryFrame>
      <InviteManager
        communitySlug={communitySlug}
        data={data}
        onInviteCreated={invite => {
          setData(current => ({
            ...current,
            results: [...current.results, { __entity_type: 'community_invite', id: invite.id }],
            community_invites: { ...current.community_invites, [invite.id]: invite },
          }))
        }}
      />
    </StoryFrame>
  )
}

export const PendingInvite: Story = {
  args: { communitySlug: communities[0]!.slug, data: withInvite },
  render: args => <InvitePreview {...args} />,
}

export const Empty: Story = {
  args: { communitySlug: communities[0]!.slug, data: emptyInvites },
  render: args => <InvitePreview {...args} />,
}

export const CreatedCodeNotice = {
  render: () => (
    <StoryFrame>
      <InviteCodeNotice
        code='https://example.com/communities/invite/1234abcd'
        onDismiss={() => {}}
      />
    </StoryFrame>
  ),
}

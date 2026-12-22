import { page_info } from '@/storybook/entities/fixtures/shared'
import { PaginatedUserCommunityList } from '@/components/users/paginated-user-community-list'
import { PaginatedUserTopicList } from '@/components/users/paginated-user-topic-list'
import { makeCommunity, makeTopic } from '@/test-helpers/api-responses'
import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { UserHostnameRelationList } from '@/components/users/user-hostname-relation-list'
import { USER_RELATION_ACTIONS } from '@/components/users/user-relation-actions'
import { UserUrlRelationList } from '@/components/users/user-url-relation-list'
import { hostnames, urlsResponse } from '@/storybook/entities/fixtures/hostnames'
import { storyCurrentUser } from '@/storybook/entities/fixtures/users'
import {
  clearStoryMutationFixture,
  setStoryMutationFixture,
} from '@/storybook/mocks/story-mutation-fixture'
import { StoryFrame } from '@/storybook/story-frame'
import type { PublicUrl } from '@/types/api-responses'

const meta = {
  title: 'Users/Relation Lists',
  parameters: { auth: { currentUser: storyCurrentUser } },
  beforeEach() {
    setStoryMutationFixture()
    return () => {
      clearStoryMutationFixture()
    }
  },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const urls = urlsResponse.results as unknown as PublicUrl[]

export const HostnamesReadOnly: Story = {
  render: () => (
    <StoryFrame width='max-w-2xl'>
      <UserHostnameRelationList
        initialData={{ results: hostnames, page_info }}
        endpoint='/api/v1/users/user-alex/domains/muted'
        emptyTitle='No domains'
        emptyDescription='Domains will appear here.'
      />
    </StoryFrame>
  ),
}

export const HostnamesManaged: Story = {
  render: () => (
    <StoryFrame width='max-w-2xl'>
      <UserHostnameRelationList
        initialData={{ results: hostnames.slice(0, 2), page_info }}
        endpoint='/api/v1/users/user-alex/domains/muted'
        emptyTitle='No domains'
        emptyDescription='Domains will appear here.'
        relationAction={USER_RELATION_ACTIONS.domain.muted}
      />
    </StoryFrame>
  ),
}

export const HostnamesEmpty: Story = {
  render: () => (
    <StoryFrame width='max-w-2xl'>
      <UserHostnameRelationList
        initialData={{ results: [], page_info }}
        endpoint='/api/v1/users/user-alex/domains/muted'
        emptyTitle='No muted domains'
        emptyDescription='Domains you mute will appear here.'
      />
    </StoryFrame>
  ),
}

export const UrlsReadOnly: Story = {
  render: () => (
    <StoryFrame width='max-w-2xl'>
      <UserUrlRelationList
        initialData={{ results: urls, page_info }}
        endpoint='/api/v1/users/user-alex/urls/saved'
        emptyTitle='No links'
        emptyDescription='Links will appear here.'
      />
    </StoryFrame>
  ),
}

export const UrlsManaged: Story = {
  render: () => (
    <StoryFrame width='max-w-2xl'>
      <UserUrlRelationList
        initialData={{ results: urls.slice(0, 2), page_info }}
        endpoint='/api/v1/users/user-alex/urls/saved'
        emptyTitle='No links'
        emptyDescription='Links will appear here.'
        relationAction={USER_RELATION_ACTIONS.url.saved}
      />
    </StoryFrame>
  ),
}

export const UrlsEmpty: Story = {
  render: () => (
    <StoryFrame width='max-w-2xl'>
      <UserUrlRelationList
        initialData={{ results: [], page_info }}
        endpoint='/api/v1/users/user-alex/urls/saved'
        emptyTitle='No saved links'
        emptyDescription='Links you save will appear here.'
      />
    </StoryFrame>
  ),
}

export const ManagedCommunityList: Story = {
  render: () => (
    <StoryFrame width='max-w-2xl'>
      <PaginatedUserCommunityList
        initialData={{ results: [makeCommunity()], page_info }}
        endpoint='/api/v1/users/user-alex/communities/saved'
        relationAction={USER_RELATION_ACTIONS.community.saved}
        emptyTitle='No entries'
        emptyDescription='No entries to show.'
      />
    </StoryFrame>
  ),
}

export const ManagedTopicList: Story = {
  render: () => (
    <StoryFrame width='max-w-2xl'>
      <PaginatedUserTopicList
        initialData={{ results: [makeTopic()], page_info }}
        endpoint='/api/v1/users/user-alex/topics/muted'
        relationAction={USER_RELATION_ACTIONS.topic.muted}
        emptyTitle='No entries'
        emptyDescription='No entries to show.'
      />
    </StoryFrame>
  ),
}

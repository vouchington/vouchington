import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { UserTagsAsideView } from '@/components/users/user-tags-aside-view'
import { storyCurrentUser } from '@/storybook/entities/fixtures/users'
import {
  clearCategoryRelationsFixture,
  setCategoryRelationsFixture,
} from '@/storybook/mocks/client-api-instance'
import { StoryFrame } from '@/storybook/story-frame'
import type { EntityRelation } from '@/lib/api/entity-relations'

const meta = {
  title: 'Users/User Tags Aside View',
  parameters: { auth: { currentUser: storyCurrentUser } },
  beforeEach() {
    setCategoryRelationsFixture()
    return () => {
      clearCategoryRelationsFixture()
    }
  },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const catalog = [
  { id: 'user-tag-expert', slug: 'expert', label: 'Expert' },
  { id: 'user-tag-reviewer', slug: 'reviewer', label: 'Reviewer' },
]

const relations = [
  {
    id: 'relation-travel',
    created_at: '2026-05-01T00:00:00.000Z',
    created_by_id: 'user-story',
    object_data: { id: 'topic-travel', name: 'Travel', slug: 'travel', topic_type: 'topic' },
  },
  {
    id: 'relation-cards',
    created_at: '2026-05-02T00:00:00.000Z',
    created_by_id: 'user-story',
    object_data: { id: 'topic-cards', name: 'Credit cards', slug: 'cards', topic_type: 'topic' },
  },
] satisfies EntityRelation[]
const initialData = {
  results: relations.map(({ id }) => ({ id, __entity_type: 'entity_relation' as const })),
  entity_relations: Object.fromEntries(relations.map(row => [row.id, row])),
  page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
}
export const WithTags: Story = {
  render: () => (
    <StoryFrame>
      <UserTagsAsideView
        userId='user-alex'
        canManageUserTags={false}
        initialData={initialData}
        catalog={catalog}
      />
    </StoryFrame>
  ),
}

export const Manageable: Story = {
  render: () => (
    <StoryFrame>
      <UserTagsAsideView
        userId='user-alex'
        canManageUserTags
        initialData={initialData}
        catalog={catalog}
      />
    </StoryFrame>
  ),
}

export const Empty: Story = {
  render: () => (
    <StoryFrame>
      <UserTagsAsideView
        userId='user-alex'
        canManageUserTags={false}
        initialData={{
          results: [],
          entity_relations: {},
          page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
        }}
        catalog={catalog}
      />
    </StoryFrame>
  ),
}

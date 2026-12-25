import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { AddToListDialog } from '@/components/lists/add-to-list-dialog'
import { posts } from '@/storybook/entities/fixtures/posts'
import { clearMyListsFixture, setMyListsFixture } from '@/storybook/mocks/client-api-instance'
import {
  clearStoryMutationFixture,
  setStoryMutationFixture,
} from '@/storybook/mocks/story-mutation-fixture'

const meta = {
  title: 'Lists/Add To List Dialog',
  component: AddToListDialog,
  beforeEach() {
    setMyListsFixture()
    setStoryMutationFixture()
    return () => {
      clearMyListsFixture()
      clearStoryMutationFixture()
    }
  },
} satisfies Meta<typeof AddToListDialog>

export default meta
type Story = StoryObj<typeof meta>

export const Post: Story = {
  args: { open: true, onOpenChange: () => {}, itemType: 'post', entityId: posts[1]!.id },
}

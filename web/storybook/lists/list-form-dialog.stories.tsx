import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import ListFormDialog from '@/components/lists/list-form-dialog'
import {
  clearStoryMutationFixture,
  setStoryMutationFixture,
} from '@/storybook/mocks/story-mutation-fixture'

const meta = {
  title: 'Lists/List Form Dialog',
  component: ListFormDialog,
  args: { onClose: () => {}, onSaved: () => {} },
  beforeEach() {
    setStoryMutationFixture()
    return () => clearStoryMutationFixture()
  },
} satisfies Meta<typeof ListFormDialog>

export default meta
type Story = StoryObj<typeof meta>

export const Create: Story = {}

export const Edit: Story = {
  args: {
    list: {
      id: 'list-card-picks',
      name: 'Card picks',
      description: 'Cards I would get again',
      visibility: 'unlisted',
    },
  },
}

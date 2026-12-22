import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { DeleteListButton } from '@/components/lists/delete-list-button'
import {
  clearStoryMutationFixture,
  setStoryMutationFixture,
} from '@/storybook/mocks/story-mutation-fixture'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'Lists/Delete List Button',
  component: DeleteListButton,
  parameters: { nextjs: { appDirectory: true } },
  beforeEach() {
    setStoryMutationFixture()
    return () => clearStoryMutationFixture()
  },
  render: args => (
    <StoryFrame width='max-w-sm'>
      <DeleteListButton {...args} />
    </StoryFrame>
  ),
} satisfies Meta<typeof DeleteListButton>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = { args: { listId: 'list-card-picks' } }

import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { EditListButton } from '@/components/lists/edit-list-button'
import {
  clearStoryMutationFixture,
  setStoryMutationFixture,
} from '@/storybook/mocks/story-mutation-fixture'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'Lists/Edit List Button',
  component: EditListButton,
  parameters: { nextjs: { appDirectory: true } },
  beforeEach() {
    setStoryMutationFixture()
    return () => clearStoryMutationFixture()
  },
  render: args => (
    <StoryFrame width='max-w-sm'>
      <EditListButton {...args} />
    </StoryFrame>
  ),
} satisfies Meta<typeof EditListButton>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  args: {
    list: {
      id: 'list-card-picks',
      name: 'Card picks',
      description: 'Cards I would get again',
      visibility: 'unlisted',
    },
  },
}

import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { QuickCreateList } from '@/components/lists/quick-create-list'
import {
  clearStoryMutationFixture,
  setStoryMutationFixture,
} from '@/storybook/mocks/story-mutation-fixture'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'Lists/Quick Create List',
  component: QuickCreateList,
  parameters: { nextjs: { appDirectory: true } },
  beforeEach() {
    setStoryMutationFixture()
    return () => clearStoryMutationFixture()
  },
  render: args => (
    <StoryFrame width='max-w-sm'>
      <QuickCreateList {...args} />
    </StoryFrame>
  ),
} satisfies Meta<typeof QuickCreateList>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  args: { saving: false, onSavingChange: () => {}, onCreated: () => {} },
}

import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { CreateListButton } from '@/components/lists/create-list-button'
import {
  clearStoryMutationFixture,
  setStoryMutationFixture,
} from '@/storybook/mocks/story-mutation-fixture'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'Lists/Create List Button',
  component: CreateListButton,
  parameters: { nextjs: { appDirectory: true } },
  beforeEach() {
    setStoryMutationFixture()
    return () => clearStoryMutationFixture()
  },
  render: () => (
    <StoryFrame width='max-w-sm'>
      <CreateListButton />
    </StoryFrame>
  ),
} satisfies Meta<typeof CreateListButton>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

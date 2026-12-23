import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { DeletePageButton } from '@/components/my/landing-pages-manager/delete-page-button'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'My/Delete Landing Page Button',
  component: DeletePageButton,
  render: args => (
    <StoryFrame width='max-w-sm'>
      <DeletePageButton {...args} />
    </StoryFrame>
  ),
} satisfies Meta<typeof DeletePageButton>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = { args: { disabled: false, onDelete: () => {} } }

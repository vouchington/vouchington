import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { ModQueueRemoveReportedContentButton } from '@/components/communities/mod-queue-remove-reported-content-button'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'Communities/Mod Queue Remove Reported Content Button',
  component: ModQueueRemoveReportedContentButton,
} satisfies Meta<typeof ModQueueRemoveReportedContentButton>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  args: {
    disabled: false,
    onConfirm: () => {},
  },
  render: args => (
    <StoryFrame>
      <ModQueueRemoveReportedContentButton {...args} />
    </StoryFrame>
  ),
}

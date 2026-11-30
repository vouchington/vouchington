import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import {
  CopyrightDesignatedAgentHint,
  CopyrightTargetLookupFailure,
} from '@/components/copyright/copyright-designated-agent-hint'

const meta = {
  title: 'Copyright/Designated Agent Hint',
  component: CopyrightDesignatedAgentHint,
} satisfies Meta<typeof CopyrightDesignatedAgentHint>

export default meta
type Story = StoryObj<typeof meta>

export const Hint: Story = {}

export const AgentPublished: Story = { args: { agentPublished: true } }

export const TargetNotFound: Story = {
  render: () => <CopyrightTargetLookupFailure reason='not-found' />,
}

export const TargetNoImages: Story = {
  render: () => <CopyrightTargetLookupFailure reason='no-images' />,
}

export const TargetInvalidUrl: Story = {
  render: () => (
    <CopyrightTargetLookupFailure
      reason='invalid-url'
      message='Enter the URL of a supported Voucha page.'
    />
  ),
}

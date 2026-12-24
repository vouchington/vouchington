import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { LandingPageAnalyticsMembershipRequired } from '@/components/my/landing-page-analytics-membership-required'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'My/Landing Page Analytics Membership Required',
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const WithoutMembership: Story = {
  render: () => (
    <StoryFrame>
      <LandingPageAnalyticsMembershipRequired />
    </StoryFrame>
  ),
}

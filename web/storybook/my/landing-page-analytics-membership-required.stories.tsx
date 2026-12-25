import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { LandingPageAnalyticsMembershipRequired } from '@/components/my/landing-page-analytics-membership-required'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'My/Landing Page Analytics Membership Required',
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const WithoutMembership: Story = {
  // An async server component cannot render in the browser, so it is awaited first.
  loaders: [async () => ({ notice: await LandingPageAnalyticsMembershipRequired() })],
  render: (_, { loaded }) => <StoryFrame>{loaded.notice}</StoryFrame>,
}

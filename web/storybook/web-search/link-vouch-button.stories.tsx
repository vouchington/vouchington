import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { LinkVouchButton } from '@/components/web-search/link-vouch-button'
import { StorybookProviders } from '@/storybook/entities/storybook-providers'

const meta = {
  title: 'WebSearch/LinkVouchButton',
  component: LinkVouchButton,
  args: {
    urlId: 'url-1',
    linkName: 'Ten quiet places to visit in Europe',
    returnHref: '/web-search?query=travel',
    vouches: { count: 12, viewer_vouch_url_id: null },
  },
  render: args => (
    <StorybookProviders>
      <LinkVouchButton {...args} />
    </StorybookProviders>
  ),
} satisfies Meta<typeof LinkVouchButton>

export default meta
type Story = StoryObj<typeof meta>

export const NotVouched: Story = {}

export const Vouched: Story = {
  args: { vouches: { count: 13, viewer_vouch_url_id: 'url-1' } },
}

export const SignedOut: Story = {
  render: args => (
    <StorybookProviders currentUser={null}>
      <LinkVouchButton {...args} />
    </StorybookProviders>
  ),
}

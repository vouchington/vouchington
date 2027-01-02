import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { LinkVouchButton } from '@/components/web-search/link-vouch-button'
import { StorybookProviders } from '@/storybook/entities/storybook-providers'

const meta = {
  title: 'WebSearch/LinkVouchButton',
  component: LinkVouchButton,
  args: {
    linkName: 'Ten quiet places to visit in Europe',
    returnHref: '/web-search?query=travel',
    vouch: {
      vouches: { count: 12, count_capped: false, viewer_vouch_url_id: null },
      isSaving: false,
      handleToggle: () => Promise.resolve(),
    },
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
  args: {
    vouch: {
      vouches: { count: 13, count_capped: false, viewer_vouch_url_id: 'url-1' },
      isSaving: false,
      handleToggle: () => Promise.resolve(),
    },
  },
}

export const CappedCount: Story = {
  args: {
    vouch: {
      vouches: { count: 100, count_capped: true, viewer_vouch_url_id: null },
      isSaving: false,
      handleToggle: () => Promise.resolve(),
    },
  },
}

export const SignedOut: Story = {
  render: args => (
    <StorybookProviders currentUser={null}>
      <LinkVouchButton {...args} />
    </StorybookProviders>
  ),
}

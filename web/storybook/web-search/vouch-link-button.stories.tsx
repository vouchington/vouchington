import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { VouchLinkButton } from '@/components/web-search/vouch-link-button'

const meta = {
  title: 'WebSearch/VouchLinkButton',
  component: VouchLinkButton,
} satisfies Meta<typeof VouchLinkButton>

export default meta
type Story = StoryObj<typeof meta>

export const SignedIn: Story = {}
export const SignedOut: Story = { args: { loginReturnHref: '/web-search?query=guides' } }

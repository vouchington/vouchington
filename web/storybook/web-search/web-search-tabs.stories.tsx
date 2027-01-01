import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { WebSearchTabs } from '@/components/web-search/web-search-tabs'

const meta = {
  title: 'WebSearch/WebSearchTabs',
  component: WebSearchTabs,
} satisfies Meta<typeof WebSearchTabs>

export default meta
type Story = StoryObj<typeof meta>

export const AllPages: Story = {
  args: { scope: 'web', query: 'travel' },
}

export const PeopleIFollow: Story = {
  args: { scope: 'following', query: '' },
}

export const Community: Story = { args: { scope: 'community', query: '', sort: 'most_vouched' } }
export const Trusted: Story = { args: { scope: 'web', query: 'travel', sort: 'trusted' } }

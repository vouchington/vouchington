import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { LinkPreview } from '@/components/web-search/web-search-result-item'

const meta = {
  title: 'WebSearch/LinkPreview',
  component: LinkPreview,
  args: {
    url: 'https://example.com/quiet-places',
    hostname: 'example.com',
    title: 'Ten quiet places to visit in Europe',
    description: 'A guide to quiet mountain villages and coastal walks.',
  },
} satisfies Meta<typeof LinkPreview>

export default meta
type Story = StoryObj<typeof meta>

export const TitleAndDescription: Story = {}

export const AddressOnly: Story = { args: { title: null, description: null } }

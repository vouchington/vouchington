import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { VouchedLinks } from '@/components/web-search/vouched-links'

const page_info = { has_next_page: false, start_cursor: null, end_cursor: null }
const meta = {
  title: 'WebSearch/VouchedLinks',
  component: VouchedLinks,
  args: { query: '', sort: 'newest', initialData: { results: [], page_info } },
} satisfies Meta<typeof VouchedLinks>
export default meta
type Story = StoryObj<typeof meta>
export const Empty: Story = {}
export const WithLinks: Story = {
  args: {
    initialData: {
      page_info,
      results: [
        {
          id: 'guide',
          url: 'https://example.com/guide',
          hostname: 'example.com',
          title: 'A guide to native plants',
          description: 'How to choose plants that attract local pollinators.',
          note: 'The planting calendar is helpful.',
          note_id: 'note',
          created_at: '2026-06-01T00:00:00Z',
        },
      ],
    },
  },
}

import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { ProfileVouches } from '@/components/web-search/profile-vouches'

const meta = {
  title: 'WebSearch/ProfileVouches',
  component: ProfileVouches,
  args: { authorId: 'author', rows: [], returnHref: '/user/alice/vouched' },
} satisfies Meta<typeof ProfileVouches>
export default meta
type Story = StoryObj<typeof meta>
export const Empty: Story = {}
export const WithNote: Story = {
  args: {
    rows: [
      {
        id: 'page',
        hostname: 'example.com',
        url: 'https://example.com/',
        title: 'Wildflowers',
        description: 'A field guide',
        created_at: '2026-06-01T00:00:00Z',
        note: 'Useful identification key.',
        note_id: 'note',
        vouches: { count: 1, count_capped: false, viewer_vouch_url_id: null },
      },
    ],
  },
}

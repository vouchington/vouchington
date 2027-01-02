import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { PublicVouchNote } from '@/components/web-search/public-vouch-note'

const meta = {
  title: 'WebSearch/PublicVouchNote',
  component: PublicVouchNote,
  args: { authorId: 'author', note: { id: 'note', text: 'The map helped me plan my walk.' } },
} satisfies Meta<typeof PublicVouchNote>
export default meta
type Story = StoryObj<typeof meta>
export const Default: Story = {}
export const LongWord: Story = { args: { note: { id: 'note', text: 'Fern'.repeat(100) } } }

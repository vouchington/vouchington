import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { RemoveVouchNote } from '@/components/admin/remove-vouch-note'

const meta = {
  title: 'Admin/RemoveVouchNote',
  component: RemoveVouchNote,
  args: { reportId: 'report' },
} satisfies Meta<typeof RemoveVouchNote>
export default meta
type Story = StoryObj<typeof meta>
export const Default: Story = {}

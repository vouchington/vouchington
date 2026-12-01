import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { CopyrightNoticeClosed } from '@/components/copyright/copyright-notice-closed'

const meta = {
  title: 'Copyright/Notice Closed',
  component: CopyrightNoticeClosed,
} satisfies Meta<typeof CopyrightNoticeClosed>

export default meta
type Story = StoryObj<typeof meta>

export const Closed: Story = {}

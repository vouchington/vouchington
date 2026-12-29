import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { CopyrightNoticeMissingHint } from '@/components/copyright/copyright-notice-missing-hint'

const meta = {
  title: 'Copyright/Notice Missing Hint',
  component: CopyrightNoticeMissingHint,
  args: { missing: ['select at least one item', 'confirm your good faith belief'] },
} satisfies Meta<typeof CopyrightNoticeMissingHint>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

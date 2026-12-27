import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import Link from 'next/link'
import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'Shared/Unsaved Changes Guard',
  component: UnsavedChangesGuard,
} satisfies Meta<typeof UnsavedChangesGuard>

export default meta
type Story = StoryObj<typeof meta>

/** Click the link to see the question. */
export const Dirty: Story = {
  args: { dirty: true },
  render: args => (
    <StoryFrame>
      <Link
        href='/topics'
        prefetch={false}
      >
        Topics
      </Link>
      <UnsavedChangesGuard {...args} />
    </StoryFrame>
  ),
}

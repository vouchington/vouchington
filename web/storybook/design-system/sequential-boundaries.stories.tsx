import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { AsideSkeleton } from '@/components/asides/aside-skeleton'
import { SequentialBoundaries } from '@/components/sequential-boundaries'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'Design System/Sequential Boundaries',
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const ResolvedSections: Story = {
  render: () => (
    <StoryFrame width='max-w-sm'>
      <SequentialBoundaries fallback={<AsideSkeleton />}>
        <p>First section</p>
        <p>Second section</p>
      </SequentialBoundaries>
    </StoryFrame>
  ),
}

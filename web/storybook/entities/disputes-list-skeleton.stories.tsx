import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { DisputesListSkeleton } from '@/components/disputes/disputes-list-skeleton'
import { EntityStoryFrame } from './entity-story-frame'

const meta = {
  title: 'Entities/Disputes List Skeleton',
  parameters: { auth: { currentUser: null } },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  render: () => (
    <EntityStoryFrame title='Disputes List Skeleton'>
      <DisputesListSkeleton />
    </EntityStoryFrame>
  ),
}

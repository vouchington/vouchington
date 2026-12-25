import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { fn } from 'storybook/test'
import { ModQueueRejectForm } from '@/components/communities/mod-queue-reject-form'
import { EntityStoryFrame } from './entity-story-frame'

const meta = {
  title: 'Entities/Communities/ModQueueRejectForm',
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const States: Story = {
  render: () => (
    <EntityStoryFrame
      title='Reject Form'
      description='A moderator rejection reason and a staff private note.'
    >
      <ModQueueRejectForm
        bulkDisabled={false}
        isStaff={false}
        loading={false}
        postId='moderator'
        reason='Off topic.'
        onCancel={fn()}
        onReasonChange={fn()}
        onSubmit={fn()}
      />
      <ModQueueRejectForm
        bulkDisabled={false}
        isAutomodHeld
        isStaff={false}
        loading={false}
        postId='held'
        reason='Held by automod.'
        onCancel={fn()}
        onReasonChange={fn()}
        onSubmit={fn()}
      />
      <ModQueueRejectForm
        bulkDisabled={false}
        isStaff
        loading={false}
        postId='staff'
        reason='Repeat spam account.'
        onCancel={fn()}
        onReasonChange={fn()}
        onSubmit={fn()}
      />
    </EntityStoryFrame>
  ),
}

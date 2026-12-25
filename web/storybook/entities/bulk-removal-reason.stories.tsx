import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { fn } from 'storybook/test'
import { BulkRemovalReason } from '@/components/moderation/bulk-removal-reason'
import { EntityStoryFrame } from './entity-story-frame'

const meta = {
  title: 'Entities/Communities/BulkRemovalReason',
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const States: Story = {
  render: () => (
    <EntityStoryFrame
      title='Bulk Removal Reason'
      description='A moderator reason, one that will not be saved, and a staff private note.'
    >
      <div className='space-y-6'>
        <div className='space-y-3'>
          <BulkRemovalReason
            authorVisibility='all'
            commentsDropPrivateNote={false}
            publishedContentDropsReason={false}
            reasonMaxLength={1000}
            value=''
            onChange={fn()}
          />
        </div>
        <div className='space-y-3'>
          <BulkRemovalReason
            authorVisibility='none'
            commentsDropPrivateNote={false}
            publishedContentDropsReason={false}
            reasonMaxLength={1000}
            value='Held by automod.'
            onChange={fn()}
          />
        </div>
        <div className='space-y-3'>
          <BulkRemovalReason
            authorVisibility='waiting-only'
            commentsDropPrivateNote={false}
            publishedContentDropsReason
            reasonMaxLength={1000}
            value='Off topic.'
            onChange={fn()}
          />
        </div>
        <div className='space-y-3'>
          <BulkRemovalReason
            commentsDropPrivateNote
            publishedContentDropsReason={false}
            privateNoteMaxLength={4000}
            value='Repeat spam account.'
            onChange={fn()}
          />
        </div>
      </div>
    </EntityStoryFrame>
  ),
}

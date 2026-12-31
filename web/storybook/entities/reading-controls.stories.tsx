import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { MarkUnreadButton, OpenedReadBookmark } from '@/components/shared/read-bookmark'
import { fn } from 'storybook/test'
import { UnreadFilter } from '@/components/shared/unread-filter'
import { EntityStoryFrame } from './entity-story-frame'
import { newsItems } from './entity-fixtures'

export default { title: 'Entities/Reading controls', component: OpenedReadBookmark } satisfies Meta<
  typeof OpenedReadBookmark
>

export const ReadingControls: StoryObj = {
  render: () => (
    <EntityStoryFrame title='Reading controls'>
      <UnreadFilter />
      <OpenedReadBookmark
        type='rss_feed_item'
        id={newsItems[0]!.id}
        initialRead
      />
    </EntityStoryFrame>
  ),
}

export const ReadItem: StoryObj = {
  render: () => (
    <EntityStoryFrame title='Read item'>
      <MarkUnreadButton
        read
        onClear={fn()}
      />
    </EntityStoryFrame>
  ),
}

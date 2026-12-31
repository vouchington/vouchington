import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { OpenedReadBookmark } from '@/components/shared/read-bookmark'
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

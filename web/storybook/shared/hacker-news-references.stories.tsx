import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { expect, within } from 'storybook/test'
import { HackerNewsConfigProvider } from '@/components/hacker-news/hacker-news-config-provider'
import { HackerNewsFilterToggle } from '@/components/hacker-news/hacker-news-filter-toggle'
import { HackerNewsReferenceLabel } from '@/components/hacker-news/hacker-news-reference-label'
import { HackerNewsReferencesAside } from '@/components/hacker-news/hacker-news-references-aside'
import { HackerNewsReferencesMenu } from '@/components/hacker-news/hacker-news-references-menu'
import { HackerNewsReferencesProvider } from '@/components/hacker-news/hacker-news-references-context'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'Shared/Hacker News References',
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const CardLabel: Story = {
  render: () => (
    <StoryFrame>
      <HackerNewsReferencesProvider
        references={{ 'item-1': { story_count: 3, comment_count: 12 } }}
      >
        <HackerNewsReferenceLabel entityId='item-1' />
      </HackerNewsReferencesProvider>
    </StoryFrame>
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('Seen on Hacker News · 3')).toBeVisible()
  },
}

export const MentionedOnly: Story = {
  render: () => (
    <StoryFrame>
      <HackerNewsReferencesProvider references={{ 'item-1': { story_count: 0, comment_count: 2 } }}>
        <HackerNewsReferenceLabel entityId='item-1' />
      </HackerNewsReferencesProvider>
    </StoryFrame>
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('Mentioned on Hacker News · 2')).toBeVisible()
  },
}

export const FilterToggle: Story = {
  render: () => (
    <StoryFrame>
      <HackerNewsFilterToggle searchKind='news' />
    </StoryFrame>
  ),
}

export const DetailAside: Story = {
  render: () => (
    <StoryFrame>
      <HackerNewsReferencesAside
        postId='post'
        references={{
          story_count: 1,
          comment_count: 1,
          stories: [
            {
              hacker_news_item_id: 4242,
              points: 17,
              reply_count: 5,
              posted_at: '2026-01-16T00:00:00.000Z',
            },
          ],
          comments: [
            {
              hacker_news_item_id: 4343,
              parent_story_item_id: 4242,
              posted_at: '2026-01-17T00:00:00.000Z',
            },
          ],
        }}
      />
    </StoryFrame>
  ),
}

export const ItemMenu: Story = {
  render: () => (
    <StoryFrame>
      <HackerNewsReferencesMenu
        itemId='rss'
        references={{
          story_count: 1,
          comment_count: 1,
          stories: [
            {
              hacker_news_item_id: 4242,
              points: 17,
              reply_count: 5,
              posted_at: '2026-01-16T00:00:00.000Z',
            },
          ],
          comments: [
            {
              hacker_news_item_id: 4343,
              parent_story_item_id: 4242,
              posted_at: '2026-01-17T00:00:00.000Z',
            },
          ],
        }}
      />
    </StoryFrame>
  ),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: /Seen on Hacker News · 1/ }),
    ).toBeVisible()
  },
}

export const VisibilityDisabled: Story = {
  render: () => (
    <StoryFrame>
      <HackerNewsConfigProvider
        initialConfig={{ references_visible: false, post_time_range_cap: '1y' }}
      >
        <HackerNewsFilterToggle searchKind='news' />
      </HackerNewsConfigProvider>
    </StoryFrame>
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole('checkbox')).not.toBeInTheDocument()
  },
}

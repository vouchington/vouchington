import { OpenedNewsArticle } from '@/components/news/opened-news-article'
import '@/storybook/mocks/client-api-instance'
import {
  NewsHistoryProvider,
  NewsHistorySlot,
  PublishNewsHistory,
  SessionNewsHistory,
  NewsHistoryList,
} from '@/components/news/news-history-slot'
import { projectNewsArticle, projectNewsHistory } from '@/components/news/news-history'
import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { newsItems } from './fixtures/feeds'

const meta = {
  title: 'Entities/News history',
  decorators: [
    Story => (
      <div className='w-[334px]'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Account: Story = {
  render: () => (
    <NewsHistoryProvider>
      <PublishNewsHistory items={projectNewsHistory(newsItems)} />
      <NewsHistorySlot />
    </NewsHistoryProvider>
  ),
}

export const Session: Story = {
  render: () => (
    <NewsHistoryProvider>
      <SessionNewsHistory />
      <NewsHistorySlot />
    </NewsHistoryProvider>
  ),
}

export const Empty: Story = {
  render: () => (
    <NewsHistoryList
      items={[]}
      signedIn={false}
    />
  ),
}

export const FirstArticleOpened: Story = {
  render: () => (
    <NewsHistoryProvider>
      <PublishNewsHistory items={[]} />
      <NewsHistorySlot />
      <OpenedNewsArticle article={projectNewsArticle(newsItems[0]!)} />
    </NewsHistoryProvider>
  ),
}

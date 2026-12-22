import { TopicListRows } from '@/components/topics/topic-list-skeleton'
import { PostListRows } from '@/components/posts/post-list-skeleton'
import { NewsListRows } from '@/components/news/news-list-skeleton'
import { use } from 'react'
import { RequestSection } from '@/components/shared/request-section'
import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import {
  TopicRowsSkeleton,
  TopicSummarySkeleton,
  SourceFollowSkeleton,
  SourceTabsSkeleton,
} from '@/components/topics/topic-section-skeletons'

const meta = { title: 'Topics/Topic List Skeleton', component: TopicRowsSkeleton } satisfies Meta<
  typeof TopicRowsSkeleton
>
export default meta
export const Default: StoryObj<typeof meta> = {}

export const Summary: StoryObj<typeof meta> = { render: () => <TopicSummarySkeleton /> }
export const Follow: StoryObj<typeof meta> = { render: () => <SourceFollowSkeleton /> }
export const Tabs: StoryObj<typeof meta> = { render: () => <SourceTabsSkeleton /> }

const failedSection = RequestSection({
  request: Promise.reject(new Error('Unavailable')),
  render: () => null,
  error: (
    <div
      role='alert'
      className='text-sm text-destructive'
    >
      Something went wrong
    </div>
  ),
})

export const Failed: StoryObj<typeof meta> = {
  render: function FailedSection() {
    return <>{use(failedSection)}</>
  },
}

export const NewsRows: StoryObj<typeof meta> = { render: () => <NewsListRows /> }

export const PostRows: StoryObj<typeof meta> = { render: () => <PostListRows /> }

export const TopicRows: StoryObj<typeof meta> = { render: () => <TopicListRows /> }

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

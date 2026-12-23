import { render } from '@testing-library/react'
import type { ComponentType } from 'react'
import { describe, expect, it } from 'vitest'
import { AsideSkeleton } from '@/components/asides/aside-skeleton'
import { DisputesListRows } from '@/components/disputes/disputes-list-skeleton'
import { DomainListRows } from '@/components/domains/domain-list-skeleton'
import { NewsListRows } from '@/components/news/news-list-skeleton'
import { PodcastListRows } from '@/components/podcasts/podcast-list-skeleton'
import { PostListRows } from '@/components/posts/post-list-skeleton'
import { SourceListRows } from '@/components/sources/source-list-skeleton'
import { TopicListRows } from '@/components/topics/topic-list-skeleton'

const skeletons: Array<{ component: ComponentType; count: number; name: string }> = [
  { component: AsideSkeleton, count: 4, name: 'aside' },
  { component: DisputesListRows, count: 24, name: 'disputes list' },
  { component: DomainListRows, count: 10, name: 'domain list' },
  { component: NewsListRows, count: 20, name: 'news list' },
  { component: PodcastListRows, count: 5, name: 'podcast list' },
  { component: PostListRows, count: 5, name: 'post list' },
  { component: SourceListRows, count: 10, name: 'source list' },
  { component: TopicListRows, count: 15, name: 'topic list' },
]

describe('list row skeletons', () => {
  it.each(skeletons)(
    'renders $count shared primitives in the $name skeleton',
    ({ component, count }) => {
      const Component = component
      const { container } = render(<Component />)

      expect(container.querySelectorAll("[data-pw='skeleton']")).toHaveLength(count)
    },
  )
})

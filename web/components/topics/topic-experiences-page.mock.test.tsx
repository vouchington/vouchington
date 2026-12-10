import '@/test-helpers/i18n/mock-json-messages'
import {
  installTopicPostListPageDoubles,
  mockGetPosts,
  mockGetTopicExperienceSummary,
} from '@/test-helpers/components/topics/topic-post-list-page.mock-support'
import { setupInfiniteScrollObserverHarness } from '@/test-helpers/infinite-scroll-observer-harness'
import { makeCommentPost } from '@/test-helpers/components/comments/comment-node-fixtures'
import type { PostsResponseBody } from '@/types/api-responses'

import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '@vouchington/api-client'
import { TopicExperiencesPage } from './topic-experiences-page'
import { getPaginatedPage } from '@/lib/api/client/paginated'
import { createTranslator } from '@ts-shared/ui-messages'
import { enMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'

vi.mock(import('@/lib/api/client/paginated'), { spy: true })
vi.mock(import('@/lib/i18n/use-translations'), async () => {
  const { createTranslator: createClientTranslator } = await import('@ts-shared/ui-messages')
  const { enMessages: clientMessages } = await import('@ts-shared/test-helpers/locale-catalogs.mts')
  return { useTranslations: () => createClientTranslator('en-US', clientMessages) }
})

function reportPage({
  slug,
  title,
  facts,
  next = null,
}: {
  slug: string
  title: string
  facts: NonNullable<PostsResponseBody['post_experience_facts']>[string]
  next?: string | null
}): PostsResponseBody {
  const post = makeCommentPost({ id: `post-${slug}`, slug, title, post_type: 'experience' })
  return {
    results: [{ id: post.id, __entity_type: 'post', ranking: 0, search_vector_ts: null }],
    page_info: { has_next_page: next !== null, end_cursor: next, start_cursor: null },
    posts: { [post.id]: post },
    posts_metrics: {},
    post_experience_facts: { [post.id]: facts },
    markdown_to_html: {},
  }
}

describe('TopicExperiencesPage', () => {
  installTopicPostListPageDoubles()
  setupInfiniteScrollObserverHarness()

  it('uses URL sort and query params for topic experiences', async () => {
    await TopicExperiencesPage({
      id: 'topic-1',
      slug: 'test-topic',
      searchParams: { q: 'balance #cards', sort: 'hot' },
    })

    expect(mockGetPosts).toHaveBeenCalledWith({
      searchParams: {
        experience_topic: 'topic-1',
        post_types: 'experience',
        q: 'balance #cards',
        sort: 'hot',
        limit: 25,
      },
    })
  })

  it('normalizes unsupported URL sorts for topic experiences', async () => {
    await TopicExperiencesPage({
      id: 'topic-1',
      slug: 'test-topic',
      searchParams: { sort: 'unsupported' },
    })

    expect(mockGetPosts).toHaveBeenCalledWith({
      searchParams: {
        experience_topic: 'topic-1',
        post_types: 'experience',
        sort: 'new',
        limit: 25,
      },
    })
  })

  it('renders recoverable hashtag search errors inline', async () => {
    mockGetPosts.mockRejectedValue(
      new ApiError('Bad Request', 400, { error: 'Topic #missing was not found' }),
    )

    const ui = await TopicExperiencesPage({
      id: 'topic-1',
      slug: 'test-topic',
      searchParams: { q: '#missing' },
    })
    render(ui)

    expect(screen.getByText('Topic #missing was not found')).toBeInTheDocument()
    expect(screen.queryByText(/"experience_topic"/)).toBeNull()
  })

  it('adds the next report page to the timeline and keeps the public outcome summary', async () => {
    mockGetPosts.mockResolvedValue(
      reportPage({
        slug: 'online-approval',
        title: 'Online approval',
        facts: {
          outcome: 'approved',
          outcome_text: null,
          occurred_on: '2026-05-01',
          occurred_precision: 'month',
        },
        next: 'older-reports',
      }),
    )
    vi.mocked(getPaginatedPage).mockResolvedValueOnce(
      reportPage({
        slug: 'statement-credit',
        title: '',
        facts: {
          outcome: null,
          outcome_text: 'The statement credit posted',
          occurred_on: null,
          occurred_precision: null,
        },
      }),
    )
    mockGetTopicExperienceSummary.mockResolvedValue({
      outcome_counts: { approved: 2, denied: 1 },
      free_form_count: 1,
    })

    render(await TopicExperiencesPage({ id: 'topic-1', slug: 'test-topic' }))
    const t = createTranslator('en-US', enMessages)
    const summary = screen.getByRole('region', { name: 'Recent public outcomes' })
    const timeline = screen.getByRole('region', { name: 'Experience timeline' })
    expect(within(summary).getByText('2')).toBeInTheDocument()
    expect(
      within(timeline).getByRole('link', { name: 'Online approval · Approved · May 2026' }),
    ).toHaveAttribute('href', '/experience/online-approval')

    fireEvent.click(
      screen.getByRole('button', {
        name: t('extracted.shared.paginatedListFooter.loadMore_ac8991ef'),
      }),
    )

    expect(
      await within(timeline).findByRole('link', {
        name: 'Untitled experience · Free-form · Date not reported',
      }),
    ).toHaveAttribute('href', '/experience/statement-credit')
    expect(screen.getByRole('link', { name: /The statement credit posted/ })).toHaveAttribute(
      'href',
      '/experience/statement-credit',
    )
    expect(getPaginatedPage).toHaveBeenCalledWith(
      '/api/v1/posts',
      expect.objectContaining({ after: 'older-reports', experience_topic: 'topic-1' }),
    )
    expect(mockGetTopicExperienceSummary).toHaveBeenCalledExactlyOnceWith('test-topic')
  })
})

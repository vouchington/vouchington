import '@/test-helpers/i18n/mock-json-messages'
import {
  installTopicPostListPageDoubles,
  mockGetPosts,
} from '@/test-helpers/components/topics/topic-post-list-page.mock-support'

import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ApiError } from '@vouchington/api-client'
import { TopicExperiencesPage } from './topic-experiences-page'

describe('TopicExperiencesPage', () => {
  installTopicPostListPageDoubles()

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
})

import { beforeEach, describe, expect, it } from 'vitest'

import {
  mockMetrics,
  mockTopic,
  setTopicCardUser,
} from '@/test-helpers/components/topics/topic-card.mock-support'

import { render, screen } from '@testing-library/react'

import { TopicCard } from '../topic-card'

describe('TopicCard', () => {
  beforeEach(() => {
    setTopicCardUser(null)
  })

  it('renders topic name', () => {
    const { container } = render(<TopicCard topic={mockTopic} />)
    expect(screen.getByText('Chase Sapphire Reserve')).toBeInTheDocument()
    expect(container.querySelector('[data-pw="topic-card"]')).not.toBeNull()
  })

  it('renders topic type badge below the title', () => {
    const { container } = render(<TopicCard topic={mockTopic} />)
    const title = container.querySelector('h2')!
    const badge = screen.getByText('Card')
    expect(badge).toBeInTheDocument()
    // Badge must appear after the title in DOM order
    expect(title.compareDocumentPosition(badge) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('renders topic description', () => {
    render(<TopicCard topic={mockTopic} />)
    expect(screen.getByText(/Premium travel rewards/)).toBeInTheDocument()
  })

  it('marks the description with the detected topic language', () => {
    render(
      <TopicCard
        topic={{
          ...mockTopic,
          markdown: 'وصف الموضوع',
          lingua_rs_detected_language: 'ar',
        }}
      />,
    )

    const description = screen.getByText('وصف الموضوع')
    expect(description).toHaveAttribute('lang', 'ar')
    expect(description).toHaveAttribute('dir', 'rtl')
  })

  it('keeps an unknown topic language outside the UI locale', () => {
    render(
      <TopicCard
        topic={{
          ...mockTopic,
          markdown: 'Unknown language description',
          lingua_rs_detected_language: null,
        }}
      />,
    )

    const description = screen.getByText('Unknown language description')
    expect(description).toHaveAttribute('lang', '')
    expect(description).toHaveAttribute('dir', 'auto')
  })

  it('omits a blank topic description', () => {
    const { container } = render(<TopicCard topic={{ ...mockTopic, markdown: '   ' }} />)
    expect(container.querySelector('[data-pw="topic-card"] p')).toBeNull()
  })

  it('renders average rating when metrics provided', () => {
    render(
      <TopicCard
        topic={mockTopic}
        metrics={mockMetrics}
      />,
    )
    // Average rating = (0*1 + 1*2 + 2*3 + 5*4 + 12*5) / 20 = 4.4
    expect(screen.getByText('4.4')).toBeInTheDocument()
  })

  it('formats signed-in reviews as a minimum and keeps plural selection numeric', () => {
    render(
      <TopicCard
        topic={mockTopic}
        metrics={mockMetrics}
        countsAreMinimum
      />,
    )
    expect(screen.getByText('20+ reviews')).toBeInTheDocument()
    expect(screen.getByText('150+ followers')).toBeInTheDocument()
  })

  it('renders review count', () => {
    render(
      <TopicCard
        topic={mockTopic}
        metrics={mockMetrics}
      />,
    )
    // Total reviews = 0 + 1 + 2 + 5 + 12 = 20
    expect(screen.getByText(/20 reviews/)).toBeInTheDocument()
  })

  it('renders follower count', () => {
    render(
      <TopicCard
        topic={mockTopic}
        metrics={mockMetrics}
      />,
    )
    expect(screen.getByText(/150 followers/)).toBeInTheDocument()
  })

  it('uses the singular follower form for one follower', () => {
    render(
      <TopicCard
        topic={mockTopic}
        metrics={{ ...mockMetrics, bookmarks: { ...mockMetrics.bookmarks, follow: 1 } }}
      />,
    )
    expect(screen.getByText('1 follower')).toBeInTheDocument()
  })

  describe('hideBookmarkActions', () => {
    it('suppresses FollowButton and mute EntityBookmarkButton when hideBookmarkActions=true', () => {
      setTopicCardUser({ account_type: null, id: 'user-1', roles: [] })
      render(
        <TopicCard
          topic={mockTopic}
          hideBookmarkActions
        />,
      )
      expect(screen.queryByTestId('follow-button')).toBeNull()
      expect(screen.queryByTestId('mute-button')).toBeNull()
    })

    it('renders FollowButton and mute EntityBookmarkButton when hideBookmarkActions=false and signed in', async () => {
      setTopicCardUser({ account_type: null, id: 'user-1', roles: [] })
      render(
        <TopicCard
          topic={mockTopic}
          hideBookmarkActions={false}
        />,
      )
      expect(await screen.findByTestId('follow-button')).toBeInTheDocument()
      expect(await screen.findByTestId('mute-button')).toBeInTheDocument()
    })
  })
})

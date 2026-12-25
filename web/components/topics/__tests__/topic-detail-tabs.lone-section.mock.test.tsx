import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { TopicDetailTabs } from '../topic-detail-tabs'
import { makeMetrics } from '@/test-helpers/components/topics/topic-metrics-fixture'

let mockPathname = '/card/topic-1/latest'

vi.mock(import('next/navigation'), () => ({
  usePathname: () => mockPathname,
}))

const emptyCounts = { discussions: 0, reviews: 0, experiences: 0, news: 0, latest: 0 }

function renderCard(counts: Partial<typeof emptyCounts>, isAuthenticated = false) {
  return render(
    <TopicDetailTabs
      topicType='card'
      topicId='topic-1'
      topicTypeName='card'
      isAuthenticated={isAuthenticated}
      metrics={makeMetrics({ count: { ...emptyCounts, ...counts } })}
    />,
  )
}

describe('TopicDetailTabs with one visible tab', () => {
  beforeEach(() => {
    mockPathname = '/card/topic-1/latest'
  })

  it('heads the section with the tab label and count instead of a tab bar', () => {
    renderCard({ latest: 5 })

    expect(screen.getByRole('heading', { level: 2, name: 'Latest (5)' })).toBeInTheDocument()
    expect(screen.queryByRole('menubar')).toBeNull()
  })

  it('renders nothing for a lone Referral Links tab, whose page has its own heading', () => {
    mockPathname = '/referral-program/topic-1/referral-links'

    const { container } = render(
      <TopicDetailTabs
        topicType='referral-program'
        topicId='topic-1'
        topicTypeName='referral_program'
        metrics={makeMetrics({ count: emptyCounts })}
      />,
    )

    expect(container).toBeEmptyDOMElement()
  })

  it('keeps the bar when a signed-in viewer also gets Manage Tags', () => {
    renderCard({ latest: 5 }, true)

    expect(screen.getByRole('menuitem', { name: 'Latest (5)' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Manage Tags' })).toBeInTheDocument()
    expect(screen.queryByRole('heading')).toBeNull()
  })

  it('keeps the bar when two sections have content', () => {
    renderCard({ latest: 5, news: 2 })

    expect(screen.getAllByRole('menuitem')).toHaveLength(2)
    expect(screen.queryByRole('heading')).toBeNull()
  })

  it('keeps the link when the only tab leads away from the current page', () => {
    mockPathname = '/card/topic-1/reviews/missing'

    renderCard({ latest: 5 })

    expect(screen.getByRole('menuitem', { name: 'Latest (5)' })).toBeInTheDocument()
    expect(screen.queryByRole('heading')).toBeNull()
  })
})

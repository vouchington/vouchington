import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeTopic } from '@/test-helpers/api-responses/topics'
import { makeRssFeed } from '@/test-helpers/components/topics/topic-route-layout-fixtures'
import { TopicDetailLayout } from '../topic-detail-layout'

vi.mock(import('../topic-detail-header'), () => ({ TopicDetailHeader: () => <header /> }))
vi.mock(import('../topic-detail-tabs'), () => ({ TopicDetailTabs: () => null }))

describe('podcast source actions', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('copies the stored address without offering iOS schemes on desktop', async () => {
    const writeText = vi.fn<Clipboard['writeText']>().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText }, userAgent: 'desktop' })
    render(
      <TopicDetailLayout
        topic={makeTopic({ topic_type: 'rss_feed' })}
        topicType='source'
        sourceFeed={makeRssFeed('podcast').results[0]}
      >
        <p>Episodes</p>
      </TopicDetailLayout>,
    )
    fireEvent.keyDown(screen.getByRole('button', { name: 'Open in…' }), { key: 'Enter' })
    expect(screen.getAllByRole('menuitem')).toHaveLength(1)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy RSS link' }))
    expect(writeText).toHaveBeenCalledWith('https://example.com/feed')
  })
})

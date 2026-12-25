import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { updateRssFeed } from '@/lib/api/client'
import { makeRssFeedResponse } from '@/test-helpers/api-responses'
import { SourceSection } from '../source-section'
import { useSourceActions } from '../use-manage-source-actions'
import {
  initialManageSourceState,
  manageSourceReducer,
  type ManageSourceRssFeed,
} from '../manage-source-model'
import { useReducer } from 'react'

vi.mock(import('@/lib/api/client'), () => ({
  updateRssFeed: vi.fn<VitestLooseMock>(),
}))

const mockUpdate = vi.mocked(updateRssFeed)

const rssFeed: ManageSourceRssFeed = {
  id: 'feed-1',
  title: 'Topic name',
  rss_feed_url: { url: 'https://example.com/feed' },
  home_page_url: null,
  is_enabled: true,
  is_discoverable: false,
  last_fetched_at: null,
  etag: null,
  last_modified_at: null,
}

function SourceForm() {
  const [state, dispatch] = useReducer(manageSourceReducer, {
    ...initialManageSourceState,
    rssFeed,
    loading: false,
  })
  const { handleSubmit, handleToggle } = useSourceActions('topic-1', state, dispatch)
  return (
    <>
      <button
        type='button'
        onClick={handleToggle}
      >
        Toggle
      </button>
      <SourceSection
        onSubmit={handleSubmit}
        rssFeed={state.rssFeed}
        saving={state.saving}
      />
    </>
  )
}

const titleField = () => screen.getByRole('textbox', { name: 'Title' })
const click = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole('button', { name }))
  })
const serverAnswers = (title: string) =>
  mockUpdate.mockResolvedValueOnce(makeRssFeedResponse({ ...rssFeed, title }))

describe('the source form title', () => {
  beforeEach(() => {
    mockUpdate.mockReset()
  })

  it('follows a title that changes after the form renders, without saving the old one', async () => {
    render(<SourceForm />)
    serverAnswers('Real title')
    await click('Toggle')

    expect(titleField()).toHaveValue('Real title')

    serverAnswers('Real title')
    await click('Update Source')

    expect(mockUpdate).toHaveBeenLastCalledWith('feed-1', {
      rss_feed_url: 'https://example.com/feed',
      topic_id: 'topic-1',
    })
  })

  it('keeps an edit through a server title change, saves it, then follows again', async () => {
    render(<SourceForm />)
    fireEvent.change(titleField(), { target: { value: 'My title' } })
    serverAnswers('Real title')
    await click('Toggle')

    expect(titleField()).toHaveValue('My title')

    serverAnswers('My title')
    await click('Update Source')

    expect(mockUpdate).toHaveBeenLastCalledWith('feed-1', {
      title: 'My title',
      rss_feed_url: 'https://example.com/feed',
      topic_id: 'topic-1',
    })

    serverAnswers('Renamed elsewhere')
    await click('Toggle')

    expect(titleField()).toHaveValue('Renamed elsewhere')
  })

  it('follows the server again after saving a title with surrounding spaces', async () => {
    render(<SourceForm />)
    fireEvent.change(titleField(), { target: { value: '  My title ' } })
    serverAnswers('My title')
    await click('Update Source')

    expect(mockUpdate).toHaveBeenLastCalledWith('feed-1', {
      title: 'My title',
      rss_feed_url: 'https://example.com/feed',
      topic_id: 'topic-1',
    })
    expect(titleField()).toHaveValue('My title')

    serverAnswers('Renamed elsewhere')
    await click('Toggle')

    expect(titleField()).toHaveValue('Renamed elsewhere')
  })

  it('keeps the edit when the save fails', async () => {
    render(<SourceForm />)
    fireEvent.change(titleField(), { target: { value: 'My title ' } })
    mockUpdate.mockRejectedValueOnce(new Error('nope'))
    await click('Update Source')
    serverAnswers('Renamed elsewhere')
    await click('Toggle')

    expect(titleField()).toHaveValue('My title ')
  })

  it('keeps text typed while the save is in flight', async () => {
    render(<SourceForm />)
    fireEvent.change(titleField(), { target: { value: 'My title ' } })
    const response = Promise.withResolvers<Awaited<ReturnType<typeof updateRssFeed>>>()
    mockUpdate.mockReturnValueOnce(response.promise)
    await click('Update Source')
    fireEvent.change(titleField(), { target: { value: 'My title, revised' } })
    await act(async () => {
      response.resolve(makeRssFeedResponse({ ...rssFeed, title: 'My title' }))
    })

    expect(titleField()).toHaveValue('My title, revised')
  })
})

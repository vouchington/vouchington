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
const serverAnswers = (title: string, url = rssFeed.rss_feed_url.url) =>
  mockUpdate.mockResolvedValueOnce(
    makeRssFeedResponse({ ...rssFeed, title, rss_feed_url: { url } }),
  )
const urlField = () => screen.getByRole('textbox', { name: 'Source URL' })
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } })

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

describe('the source form URL', () => {
  beforeEach(() => {
    mockUpdate.mockReset()
  })

  it('shows a URL changed elsewhere and does not send it with a title-only change', async () => {
    render(<SourceForm />)
    serverAnswers('Topic name', 'https://example.com/moved')
    await click('Toggle')

    expect(urlField()).toHaveValue('https://example.com/moved')

    type(titleField(), 'My title')
    serverAnswers('My title', 'https://example.com/moved')
    await click('Update Source')

    expect(mockUpdate).toHaveBeenLastCalledWith('feed-1', {
      title: 'My title',
      topic_id: 'topic-1',
    })
  })

  it('keeps an edit through a server URL change, saves it, then follows again', async () => {
    render(<SourceForm />)
    type(urlField(), 'https://example.com/mine')
    serverAnswers('Topic name', 'https://example.com/moved')
    await click('Toggle')

    expect(urlField()).toHaveValue('https://example.com/mine')

    serverAnswers('Topic name', 'https://example.com/mine')
    await click('Update Source')

    expect(mockUpdate).toHaveBeenLastCalledWith('feed-1', {
      rss_feed_url: 'https://example.com/mine',
      topic_id: 'topic-1',
    })

    serverAnswers('Topic name', 'https://example.com/moved-again')
    await click('Toggle')

    expect(urlField()).toHaveValue('https://example.com/moved-again')
  })

  it('keeps the edit when the save fails', async () => {
    render(<SourceForm />)
    type(urlField(), 'https://example.com/mine')
    mockUpdate.mockRejectedValueOnce(new Error('nope'))
    await click('Update Source')
    serverAnswers('Topic name', 'https://example.com/moved')
    await click('Toggle')

    expect(urlField()).toHaveValue('https://example.com/mine')
  })

  it.each([
    ['text typed', 'https://example.com/mine-revised'],
    ['a return to the old URL made', 'https://example.com/feed'],
  ])('keeps %s while the save is in flight', async (_name, typed) => {
    render(<SourceForm />)
    type(urlField(), 'https://example.com/mine')
    const response = Promise.withResolvers<Awaited<ReturnType<typeof updateRssFeed>>>()
    mockUpdate.mockReturnValueOnce(response.promise)
    await click('Update Source')
    type(urlField(), typed)
    await act(async () => {
      response.resolve(
        makeRssFeedResponse({ ...rssFeed, rss_feed_url: { url: 'https://example.com/mine' } }),
      )
    })

    expect(urlField()).toHaveValue(typed)
  })
})

describe('retrying a source update', () => {
  beforeEach(() => {
    mockUpdate.mockReset()
  })

  it('restores the original title alongside a new URL after a lost reply', async () => {
    render(<SourceForm />)
    type(titleField(), 'Temporary title')
    mockUpdate.mockRejectedValueOnce(new Error('Connection closed'))
    await click('Update Source')

    type(titleField(), 'Topic name')
    type(urlField(), 'https://example.com/new')
    serverAnswers('Topic name', 'https://example.com/new')
    await click('Update Source')
    expect(mockUpdate).toHaveBeenLastCalledWith('feed-1', {
      topic_id: 'topic-1',
      title: 'Topic name',
      rss_feed_url: 'https://example.com/new',
    })
  })

  it('retries only the uncertain URL and stops after confirmation', async () => {
    render(<SourceForm />)
    type(urlField(), 'https://example.com/new')
    mockUpdate.mockRejectedValueOnce(new Error('Connection closed'))
    await click('Update Source')

    type(urlField(), rssFeed.rss_feed_url.url)
    serverAnswers('Newer title')
    await click('Update Source')
    expect(mockUpdate).toHaveBeenLastCalledWith('feed-1', {
      topic_id: 'topic-1',
      rss_feed_url: rssFeed.rss_feed_url.url,
    })
    expect(titleField()).toHaveValue('Newer title')

    type(titleField(), 'Final title')
    serverAnswers('Final title')
    await click('Update Source')
    expect(mockUpdate).toHaveBeenLastCalledWith('feed-1', {
      topic_id: 'topic-1',
      title: 'Final title',
    })
  })
})

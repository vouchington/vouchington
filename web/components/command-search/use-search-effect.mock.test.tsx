import { act, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EMPTY_RESULTS, searchByTab, type SearchResults } from '../command-search-data'
import { ApiError } from '@vouchington/api-client'
import { useSearchEffect } from './use-search-effect'
import { fetchCombinedSearch } from '@/lib/api/client/search'
import { fetchFediverseSearch } from '@/lib/api/client/fediverse'
import onError from '@/lib/on-error'

vi.mock(import('../command-search-data'), async importOriginal => ({
  ...(await importOriginal()),
  searchByTab: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/search'), () => ({
  fetchCombinedSearch: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/fediverse'), () => ({
  fetchFediverseSearch: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/on-error'), () => ({ default: vi.fn<VitestLooseMock>() }))

const mockFetchCombinedSearch = vi.mocked(fetchCombinedSearch)
const mockFetchFediverseSearch = vi.mocked(fetchFediverseSearch)

function SearchEffectProbe({ tab = 'all' }: { tab?: 'all' | 'topics' }) {
  const [results, setResults] = useState<SearchResults>(EMPTY_RESULTS)
  const [loading, setLoading] = useState(false)
  useSearchEffect('fast', tab, true, setResults, setLoading)
  return (
    <>
      <div data-testid='loading'>{String(loading)}</div>
      <div data-testid='search-key'>{results.searchKey}</div>
      <div data-testid='topics'>{results.topics.map(topic => topic.name).join(',')}</div>
      <div data-testid='error'>{results.errorMessage ?? ''}</div>
      <div data-testid='fediverse'>{results.fediverse.map(item => item.title).join(',')}</div>
    </>
  )
}

function makeTopic(id: string, name: string): SearchResults['topics'][number] {
  return {
    __entity_type: 'topic',
    id,
    name,
    slug: id,
    markdown: '',
    aliases: [],
    topic_type: 'topic',
    is_noindexed: false,
    should_allow_reviews: true,
    created_at: '2026-01-01T00:00:00.000Z',
    logo_image_id: null,
    hero_image_id: null,
    rewards_program_id: null,
    referral_program_id: null,
    created_by: { account_type: null, id: 'user-1', username: 'user' },
    updated_by: { account_type: null, id: 'user-1', username: 'user' },
  }
}

function makeFediverseResult(
  title: string,
): Awaited<ReturnType<typeof fetchFediverseSearch>>['buckets'][number]['items'][number] {
  return {
    provider: 'peertube',
    result_type: 'video',
    source_hostname: 'videos.example',
    external_url: 'https://videos.example/watch/1',
    title,
    summary: '',
    author_name: null,
    author_url: null,
    published_at: null,
  }
}

describe('useSearchEffect', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('renders combined search results before delayed Fediverse results', async () => {
    let resolveFediverse:
      | ((value: Awaited<ReturnType<typeof fetchFediverseSearch>>) => void)
      | undefined
    const fediversePromise = new Promise<Awaited<ReturnType<typeof fetchFediverseSearch>>>(
      resolve => {
        resolveFediverse = resolve
      },
    )
    mockFetchCombinedSearch.mockResolvedValueOnce({
      ...EMPTY_RESULTS,
      topics: [makeTopic('topic-fast', 'Fast Topic')],
    })
    mockFetchFediverseSearch.mockReturnValueOnce(fediversePromise)

    render(<SearchEffectProbe />)

    await act(async () => {
      vi.advanceTimersByTime(350)
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(screen.getByTestId('loading')).toHaveTextContent('false')
    expect(screen.getByTestId('topics')).toHaveTextContent('Fast Topic')
    expect(screen.getByTestId('fediverse')).toHaveTextContent('')

    await act(async () => {
      resolveFediverse?.({
        buckets: [
          { provider: 'peertube', status: 'ok', items: [makeFediverseResult('Slow Video')] },
        ],
      })
      await fediversePromise
    })

    expect(screen.getByTestId('fediverse')).toHaveTextContent('Slow Video')
  })

  it('still renders Fediverse results when the combined search is rejected', async () => {
    const rejection = new Error('Too many hashtag topic identifiers')
    mockFetchCombinedSearch.mockRejectedValueOnce(rejection)
    mockFetchFediverseSearch.mockResolvedValueOnce({
      buckets: [
        { provider: 'peertube', status: 'ok', items: [makeFediverseResult('Remote Video')] },
      ],
    })

    render(<SearchEffectProbe />)

    await act(async () => {
      vi.advanceTimersByTime(350)
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(screen.getByTestId('loading')).toHaveTextContent('false')
    expect(screen.getByTestId('topics')).toHaveTextContent('')
    expect(screen.getByTestId('fediverse')).toHaveTextContent('Remote Video')
    expect(screen.getByTestId('search-key')).toHaveTextContent('all\0fast')
    expect(onError).toHaveBeenCalledWith(
      rejection,
      expect.objectContaining({ fallback: 'Search failed. Please try again.' }),
    )
  })

  it('reports a rejected per-tab search through onError', async () => {
    const rejection = new Error('tab search rejected')
    vi.mocked(searchByTab).mockRejectedValueOnce(rejection)

    render(<SearchEffectProbe tab='topics' />)

    await act(async () => {
      vi.advanceTimersByTime(350)
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(screen.getByTestId('loading')).toHaveTextContent('false')
    expect(onError).toHaveBeenCalledWith(rejection, expect.anything())
  })

  it('sets an inline translated message and skips toast on NAME_SEARCH_TOO_LONG', async () => {
    const rejection = new ApiError('Search query must be 16 words or fewer', 422, {
      code: 'NAME_SEARCH_TOO_LONG',
      limit: 16,
    })
    vi.mocked(searchByTab).mockRejectedValueOnce(rejection)

    render(<SearchEffectProbe tab='topics' />)

    await act(async () => {
      vi.advanceTimersByTime(350)
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(screen.getByTestId('error')).toHaveTextContent('Use 16 words or fewer.')
    expect(onError).toHaveBeenCalledWith(rejection, expect.objectContaining({ display: 'inline' }))
  })
})

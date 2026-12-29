import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { allTabBatch } from '@ts-shared/test-helpers/article-click.mts'
import { Command, CommandList } from '@/components/ui/command'
import { fetchCombinedSearch } from '@/lib/api/client/search'
import { EMPTY_RESULTS } from '../../command-search-data'
import { NewsResults } from '../result-groups-extra'

describe('combined news search', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sends the events route fixture from an All result without a URL ID or media type', async () => {
    const news = [
      {
        id: allTabBatch.events[0].page_id,
        url: 'https://example.com/news',
        title: 'Breaking news',
        feed_title: 'Feed',
      },
    ]
    const send = vi.fn<typeof fetch>(async () => Response.json({ ...EMPTY_RESULTS, news }))
    vi.stubGlobal('fetch', send)
    const results = await fetchCombinedSearch('news', new AbortController().signal)
    render(
      <Command shouldFilter={false}>
        <CommandList>
          <NewsResults
            activeTab='all'
            results={results}
            onOpenChange={() => undefined}
          />
        </CommandList>
      </Command>,
    )
    expect(fireEvent.click(screen.getByText('Breaking news'))).toBe(true)
    expect(send).toHaveBeenCalledWith(
      '/api/v1/events',
      expect.objectContaining({ body: JSON.stringify(allTabBatch) }),
    )
  })
})

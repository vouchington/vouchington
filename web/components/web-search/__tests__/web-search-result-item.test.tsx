import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { WebSearchResultItem } from '../web-search-result-item'
import type { WebSearchResultItem as WebSearchResultItemType } from '@/types/api-responses'

function makeItem(overrides: Partial<WebSearchResultItemType> = {}): WebSearchResultItemType {
  return {
    url: {
      __entity_type: 'url',
      id: 'url-1',
      url: 'https://example.com/article',
      pathname: '/article',
      search_params: {},
      canonical_url_id: null,
      hostname: {
        __entity_type: 'hostname',
        id: 'hostname-1',
        hostname: 'example.com',
        topic_id: null,
      },
    },
    title: null,
    description: null,
    snippet: null,
    match_type: 'url',
    vouches: { count: 0, count_capped: false, viewer_vouch_url_id: null },
    endorsements: [],
    ...overrides,
  }
}

function renderItem(result: WebSearchResultItemType) {
  return render(
    <WebSearchResultItem
      result={result}
      vouch={{ vouches: result.vouches, isSaving: false, handleToggle: () => Promise.resolve() }}
      returnHref='/web-search?query=test'
    />,
  )
}

describe('WebSearchResultItem', () => {
  it('renders a link to the external URL', () => {
    renderItem(makeItem())
    const link = screen.getByRole('link', { name: 'https://example.com/article' })
    expect(link.getAttribute('href')).toBe('https://example.com/article')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toContain('noopener')
  })

  it('renders hostname when present', () => {
    renderItem(makeItem())
    expect(screen.getByText('example.com')).toBeInTheDocument()
  })

  it('renders snippet with highlighted marks', () => {
    const snippet = 'Some text ⟦MARK⟧highlighted⟦/MARK⟧ more text'
    renderItem(makeItem({ snippet, description: 'Hidden description', match_type: 'content' }))
    const container = document.querySelector('[data-pw="web-search-result-snippet"]')
    expect(container?.querySelector('mark')?.textContent).toBe('highlighted')
    expect(screen.queryByText('Hidden description')).toBeNull()
  })

  it('renders surrounding text nodes around marks', () => {
    const snippet = 'Before ⟦MARK⟧word⟦/MARK⟧ after'
    renderItem(makeItem({ snippet, description: 'Hidden description', match_type: 'content' }))
    const container = document.querySelector('[data-pw="web-search-result-snippet"]')
    expect(container?.textContent).toContain('Before')
    expect(container?.textContent).toContain('word')
    expect(container?.textContent).toContain('after')
  })

  it('renders multiple marks in one snippet', () => {
    const snippet = '⟦MARK⟧first⟦/MARK⟧ gap ⟦MARK⟧second⟦/MARK⟧'
    renderItem(makeItem({ snippet, description: 'Hidden description', match_type: 'content' }))
    const container = document.querySelector('[data-pw="web-search-result-snippet"]')
    const marks = container?.querySelectorAll('mark') ?? []
    expect(marks).toHaveLength(2)
    expect(marks[0]?.textContent).toBe('first')
    expect(marks[1]?.textContent).toBe('second')
  })

  it('renders URL match hint when snippet is null and match_type is url', () => {
    renderItem(makeItem({ snippet: null, match_type: 'url' }))
    expect(screen.getByText('URL match')).toBeInTheDocument()
  })

  it('does not render snippet area when snippet is null and match_type is content', () => {
    renderItem(makeItem({ snippet: null, match_type: 'content' }))
    expect(document.querySelector('[data-pw="web-search-result-snippet"]')).toBeNull()
  })

  it('renders remaining text when a MARK_OPEN has no matching MARK_CLOSE', () => {
    const snippet = 'prefix ⟦MARK⟧no close here'
    renderItem(makeItem({ snippet, description: 'Hidden description', match_type: 'content' }))
    const container = document.querySelector('[data-pw="web-search-result-snippet"]')
    expect(container?.textContent).toContain('prefix')
    expect(container?.textContent).toContain('no close here')
  })

  it('shows the title, site and description when no matching text is available', () => {
    renderItem(makeItem({ title: 'A good article', description: 'A short introduction' }))
    expect(screen.getByRole('link', { name: 'A good article' })).toHaveAttribute(
      'href',
      'https://example.com/article',
    )
    expect(screen.getByText('A short introduction')).toBeVisible()
  })

  it('says members endorsed a link without naming them', () => {
    renderItem(makeItem({ endorsements: [{ signal: 'posted', users: [] }] }))
    expect(screen.getByRole('listitem')).toHaveTextContent('Posted by members')
  })

  it('sends a signed-out visitor who vouches to sign in and back to this search', () => {
    renderItem(makeItem())
    const href = screen
      .getByRole('link', { name: 'Vouch for https://example.com/article' })
      .getAttribute('href')
    expect(new URL(href ?? '', 'https://voucha.test').searchParams.get('next')).toBe(
      '/web-search?query=test',
    )
  })
})

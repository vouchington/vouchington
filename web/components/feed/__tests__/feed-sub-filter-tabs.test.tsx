import '@/test-helpers/i18n/mock-json-messages'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { FeedSubFilterTabs } from '../feed-sub-filter-tabs'

function readTabs() {
  return within(screen.getByRole('navigation', { name: 'Feed filters' }))
    .getAllByRole('link')
    .map(tab => [tab.textContent, tab.getAttribute('href')])
}

describe('FeedSubFilterTabs', () => {
  it('shows every posts split, including joined communities', () => {
    render(
      <FeedSubFilterTabs
        category='posts'
        activeFilterPath='/feed/posts/communities'
      />,
    )

    expect(readTabs()).toEqual([
      ['Following', '/feed/posts'],
      ['People', '/feed/posts/friends'],
      ['Topics', '/feed/posts/topics'],
      ['Communities', '/feed/posts/communities'],
    ])
    expect(screen.getByRole('link', { current: 'page' })).toHaveTextContent('Communities')
  })

  it('lets the keyboard follow a tab', () => {
    render(
      <FeedSubFilterTabs
        category='posts'
        activeFilterPath='/feed/posts'
      />,
    )

    // fireEvent returns false when a handler cancels the key, which would block the link.
    expect(
      fireEvent.keyDown(screen.getByRole('link', { name: 'Communities' }), { key: 'Enter' }),
    ).toBe(true)
  })

  it('leads with sources on the news feed', () => {
    render(
      <FeedSubFilterTabs
        category='news'
        activeFilterPath='/feed/news'
      />,
    )

    expect(readTabs()).toEqual([
      ['Following', '/feed/news'],
      ['Sources', '/feed/news/sources'],
      ['Topics', '/feed/news/topics'],
      ['People', '/feed/news/friends'],
      ['Communities', '/feed/news/communities'],
      ['Lists', '/feed/news/lists'],
    ])
    expect(screen.getByRole('link', { current: 'page' })).toHaveTextContent('Following')
  })
})

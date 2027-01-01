import { screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { renderSidebar, setMockPathname } from '@/test-helpers/components/app-sidebar-fixtures'
import type { User } from '@/types/user'

describe('AppSidebar Bookmarks', () => {
  beforeEach(() => {
    setMockPathname('/')
  })

  const paths = ['/posts', '/topics', '/domains', '/users']
  it.each([...paths, '/communities'])('hides Bookmarks for guests on %s', path => {
    setMockPathname(path)
    renderSidebar()
    expect(screen.queryByText('Bookmarks')).toBeNull()
  })
  it.each(paths)('shows Bookmarks for authenticated users on %s', path => {
    setMockPathname(path)
    renderSidebar({ id: 'u1', roles: ['user'] } as User)
    expect(screen.getByText('Bookmarks')).toBeInTheDocument()
  })
  describe('Posts intent Bookmarks group', () => {
    beforeEach(() => {
      setMockPathname('/posts')
    })

    it('Saved Posts link has correct href', () => {
      renderSidebar({ id: 'u1', roles: ['user'] } as User)
      expect(screen.getByRole('link', { name: /^Saved Posts$/i }).getAttribute('href')).toBe(
        '/my/posts/saved',
      )
    })
  })

  describe('Topics intent Bookmarks group', () => {
    beforeEach(() => {
      setMockPathname('/topics')
    })

    it('Followed Topics link has correct href', () => {
      renderSidebar({ id: 'u1', roles: ['user'] } as User)
      expect(screen.getByRole('link', { name: /^Followed Topics$/i }).getAttribute('href')).toBe(
        '/my/topics/following',
      )
    })
  })

  describe('Web Search intent Bookmarks group', () => {
    beforeEach(() => {
      setMockPathname('/domains')
    })

    it('Saved Links link has correct href', () => {
      renderSidebar({ id: 'u1', roles: ['user'] } as User)
      expect(screen.getByRole('link', { name: /^Saved Links$/i }).getAttribute('href')).toBe(
        '/my/urls/saved',
      )
      expect(screen.getByRole('link', { name: 'Vouched Links' })).toHaveAttribute(
        'href',
        '/my/urls/vouched',
      )
    })
  })

  describe('News intent Bookmarks group', () => {
    beforeEach(() => {
      setMockPathname('/news')
    })

    it('hides Bookmarks groups for unauthenticated users', () => {
      renderSidebar()
      expect(screen.queryByText('News Bookmarks')).toBeNull()
      expect(screen.queryByText('Source Bookmarks')).toBeNull()
    })

    it('shows News Bookmarks and Source Bookmarks groups for authenticated users', () => {
      renderSidebar({ id: 'u1', roles: ['user'] } as User)
      expect(screen.getByText('News Bookmarks')).toBeInTheDocument()
      expect(screen.getByText('Source Bookmarks')).toBeInTheDocument()
    })

    it('Saved News link has correct href', () => {
      renderSidebar({ id: 'u1', roles: ['user'] } as User)
      expect(screen.getByRole('link', { name: /^Saved News$/i }).getAttribute('href')).toBe(
        '/my/news-items/saved',
      )
    })

    it('Followed News Sources link has correct href', () => {
      renderSidebar({ id: 'u1', roles: ['user'] } as User)
      expect(
        screen.getByRole('link', { name: /^Followed News Sources$/i }).getAttribute('href'),
      ).toBe('/my/news-sources')
    })

    it('Recently Viewed News Sources link has correct href', () => {
      renderSidebar({ id: 'u1', roles: ['user'] } as User)
      expect(
        screen.getByRole('link', { name: /^Recently Viewed News Sources$/i }).getAttribute('href'),
      ).toBe('/my/news-sources/viewed')
    })
  })

  describe('Friends intent Bookmarks group', () => {
    beforeEach(() => {
      setMockPathname('/users')
    })

    it('Following link has correct href', () => {
      renderSidebar({ id: 'u1', roles: ['user'] } as User)
      expect(screen.getByRole('link', { name: /^Following$/i }).getAttribute('href')).toBe(
        '/my/users/following',
      )
    })
  })
})

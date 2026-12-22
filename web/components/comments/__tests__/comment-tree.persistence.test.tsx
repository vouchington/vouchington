import { act, fireEvent, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  makeComment,
  makeData,
  renderWithAuth,
} from '@/test-helpers/components/comment-tree-fixtures'
import { CommentTree } from '../comment-tree'
import { getPreference, setPreference } from '@/lib/preferences/storage'
import type { PostsResponseBody } from '@/types/api-responses'

describe('comment-tree', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getPreference).mockImplementation(name => localStorage.getItem(name) ?? undefined)
    vi.mocked(setPreference).mockReset()
    localStorage.clear()
  })

  describe('CommentTree', () => {
    it('hydrates collapsedIds from localStorage on mount', async () => {
      localStorage.setItem('comments-collapsed:root-1', JSON.stringify(['c1']))

      const parent = makeComment('c1', 'root-1', 'alice')
      const child = makeComment('c2', 'c1', 'bob')
      const data: PostsResponseBody = {
        results: [
          { __entity_type: 'post', id: 'c1', ranking: 0, search_vector_ts: null },
          { __entity_type: 'post', id: 'c2', ranking: 0, search_vector_ts: null },
        ],
        page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
        posts: { c1: parent, c2: { ...child, parent_post_id: 'c1' } },
        posts_metrics: {},
        markdown_to_html: {
          c1: '<p>Parent</p>',
          c2: '<p>Child</p>',
        },
      }

      await act(async () => {
        renderWithAuth(
          <CommentTree
            data={data}
            rootPostId='root-1'
            rootPostType='discussion'
            rootLockedAt={null}
            isAdmin={false}
            hideDownCount={false}
          />,
        )
      })

      // c1 is collapsed — its body MarkdownContent and children are not rendered
      // The parent content '<p>Parent</p>' should NOT appear (collapsed body is hidden)
      // The child content '<p>Child</p>' should also NOT appear
      const markdowns = screen.queryAllByTestId('markdown')
      expect(markdowns.find(el => el.textContent === '<p>Parent</p>')).toBeUndefined()
      expect(markdowns.find(el => el.textContent === '<p>Child</p>')).toBeUndefined()
      function receive(newValue: string) {
        localStorage.setItem('comments-collapsed:root-1', newValue)
        act(() => {
          window.dispatchEvent(
            new StorageEvent('storage', { key: 'comments-collapsed:root-1', newValue }),
          )
        })
      }
      receive('[false]')
      expect(screen.queryByText('<p>Parent</p>')).toBeNull()
      receive('[]')
      expect(screen.getByText('<p>Parent</p>')).toBeVisible()
    })

    it('persists collapse toggle to localStorage', async () => {
      const comments = [makeComment('1', 'root-1', 'alice')]
      const data = makeData(comments)

      renderWithAuth(
        <CommentTree
          data={data}
          rootPostId='root-1'
          rootPostType='discussion'
          rootLockedAt={null}
          isAdmin={false}
          hideDownCount={false}
        />,
      )

      const collapseButton = screen.getByRole('button', { name: 'Collapse comment thread' })
      fireEvent.click(collapseButton)

      expect(vi.mocked(setPreference)).toHaveBeenCalledWith(
        'comments-collapsed:root-1',
        JSON.stringify(['1']),
      )
    })

    it('syncs a collapsed deleted placeholder with replies and restores it after reload', () => {
      const key = 'comments-collapsed:root-1'
      vi.mocked(setPreference).mockImplementation((name, value) =>
        localStorage.setItem(name, value),
      )
      const data = makeData([
        {
          ...makeComment('1', 'root-1'),
          placeholder_state: 'deleted',
          deleted_at: '2026-12-01T00:00:00Z',
        },
        makeComment('2', '1', 'bob'),
      ])
      function openTab() {
        return renderWithAuth(
          <CommentTree
            data={data}
            rootPostId='root-1'
            rootPostType='discussion'
            rootLockedAt={null}
            isAdmin={false}
            hideDownCount={false}
          />,
        )
      }

      const source = within(openTab().container)
      const other = openTab()
      const peer = within(other.container)
      const reply = '<p>Comment 2</p>'
      expect(source.getByText(reply)).toBeVisible()
      expect(peer.getByText(reply)).toBeVisible()
      fireEvent.click(source.getAllByRole('button', { name: 'Collapse comment thread' })[0]!)
      expect(source.queryByText(reply)).toBeNull()
      expect(peer.getByText(reply)).toBeVisible()
      const newValue = localStorage.getItem(key)
      expect(newValue).toBe('["1"]')
      act(() => {
        window.dispatchEvent(new StorageEvent('storage', { key, newValue }))
      })
      const expand = { name: 'Expand comment thread' }
      expect(peer.getByRole('button', expand)).toBeVisible()
      expect(peer.queryByText(reply)).toBeNull()
      other.unmount()
      const reloaded = within(openTab().container)
      expect(reloaded.getByRole('button', expand)).toBeVisible()
      expect(reloaded.queryByText(reply)).toBeNull()
    })

    it('keeps the 500 most recent collapses including unloaded replies', () => {
      const key = 'comments-collapsed:root-1'
      const ids = Array.from({ length: 501 }, (_, index) => `unloaded-${index}`)
      localStorage.setItem(key, JSON.stringify(ids))
      renderWithAuth(
        <CommentTree
          data={makeData([makeComment('1', 'root-1', 'alice')])}
          rootPostId='root-1'
          rootPostType='discussion'
          rootLockedAt={null}
          isAdmin={false}
          hideDownCount={false}
        />,
      )
      expect(setPreference).toHaveBeenLastCalledWith(key, JSON.stringify(ids.slice(1)))
      fireEvent.click(screen.getByRole('button', { name: 'Collapse comment thread' }))
      expect(setPreference).toHaveBeenLastCalledWith(key, JSON.stringify([...ids.slice(2), '1']))

      vi.mocked(setPreference).mockClear()
      act(() => {
        const newValue = JSON.stringify(['1', ...ids.slice(1)])
        localStorage.setItem(key, newValue)
        window.dispatchEvent(new StorageEvent('storage', { key, newValue }))
      })
      expect(screen.getByRole('button', { name: 'Collapse comment thread' })).toBeVisible()
      expect(setPreference).not.toHaveBeenCalled()
    })
  })
})

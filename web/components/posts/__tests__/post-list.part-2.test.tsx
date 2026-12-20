import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen } from '@testing-library/react'

import {
  makePage,
  mockReceiveLoadMore,
  postListMockData,
  renderWithListStyle,
} from '@/test-helpers/components/posts/post-list.mock-support'

import { PostList } from '../post-list'
import { getPaginatedPage } from '@/lib/api/client'
import type { PostsResponseBody } from '@/types/api-responses'
describe('PostList', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
  })

  it('omits posts hidden by the current viewer', () => {
    const dataWithHiddenPost: PostsResponseBody = {
      ...postListMockData,
      bookmarks: {
        'post-1': { hide: true },
      },
    }

    renderWithListStyle(<PostList data={dataWithHiddenPost} />)

    expect(screen.queryByText('First Post')).toBeNull()
    expect(screen.getByText('Second Post')).toBeInTheDocument()
  })

  it('keeps a comment the viewer hid, since hide only collapses it in its thread', () => {
    const [first, second] = Object.values(postListMockData.posts)
    const dataWithHiddenComment: PostsResponseBody = {
      ...postListMockData,
      posts: {
        ...postListMockData.posts,
        [first!.id]: { ...first!, post_type: 'comment' },
      },
      bookmarks: { [first!.id]: { hide: true }, [second!.id]: { hide: true } },
    }

    renderWithListStyle(<PostList data={dataWithHiddenComment} />)

    expect(screen.getByText('First Post')).toBeInTheDocument()
    expect(screen.queryByText('Second Post')).toBeNull()
  })

  it('omits posts hidden during the current session', async () => {
    renderWithListStyle(<PostList data={postListMockData} />)

    await act(async () => {
      screen.getByRole('button', { name: 'Hide First Post' }).click()
    })

    expect(screen.queryByText('First Post')).toBeNull()
    expect(screen.getByText('Second Post')).toBeInTheDocument()
  })

  it('accumulates posts from the next page when loadMore is triggered', async () => {
    const page1 = makePage('post-1', 'First Post', true, 'cursor1')
    const page2 = makePage('post-2', 'Second Post', false, null)
    vi.mocked(getPaginatedPage).mockResolvedValueOnce(page2)

    renderWithListStyle(
      <PostList
        data={page1}
        nextPageEndpoint='/api/v1/posts'
        nextPageParams={{ post_types: 'review', sort: 'new', limit: 25 }}
      />,
    )

    expect(screen.getByText('First Post')).toBeInTheDocument()
    expect(screen.queryByText('Second Post')).toBeNull()

    const loadMore = mockReceiveLoadMore.mock.calls.at(-1)![0] as () => Promise<void>
    await act(async () => {
      await loadMore()
    })

    expect(screen.getByText('First Post')).toBeInTheDocument()
    expect(screen.getByText('Second Post')).toBeInTheDocument()
  })

  it.each([true, false])('restores page two with router data retained=%s', async retained => {
    const first = makePage('post-1', 'First Post', true, 'cursor1')
    const second = makePage('post-2', 'Second Post', false, null)
    vi.mocked(getPaginatedPage).mockResolvedValue(second)
    const scroll = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})
    const mount = (data: PostsResponseBody) =>
      renderWithListStyle(
        <PostList
          data={data}
          nextPageEndpoint='/api/v1/posts'
        />,
      )
    const view = mount(first)
    const loadMore = mockReceiveLoadMore.mock.calls.at(-1)![0] as () => Promise<void>
    await act(async () => {
      await loadMore()
    })
    const link = screen.getByRole('link', { name: 'Second Post' })
    vi.spyOn(link.parentElement!, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 120, 300, 200),
    )
    link.addEventListener('click', event => event.preventDefault())
    fireEvent.click(link)
    view.unmount()
    const restored = mount(retained ? first : { ...first })
    expect(await screen.findByText('Second Post')).toBeInTheDocument()
    restored.unmount()
    scroll.mockClear()
    mount(retained ? first : { ...first })
    expect(await screen.findByText('Second Post')).toBeInTheDocument()
    expect(getPaginatedPage).toHaveBeenCalledTimes(retained ? 1 : 3)
    expect(scroll).toHaveBeenCalledWith({ top: -120, behavior: 'instant' })
    scroll.mockRestore()
    history.replaceState(null, '')
  })
})

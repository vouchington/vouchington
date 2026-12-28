import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useThreadMessages } from '../use-thread-messages'
import onError from '@/lib/on-error'

vi.mock(import('@/lib/on-error'), () => ({ default: vi.fn<VitestLooseMock>() }))

function page(ids: string[], cursor: string | null = null) {
  return {
    results: ids.map(id => ({ id })),
    page_info: { has_next_page: cursor !== null, end_cursor: cursor },
  }
}

function setup() {
  const fetchPage = vi.fn<(after?: string) => Promise<ReturnType<typeof page>>>()
  const { result } = renderHook(() =>
    useThreadMessages({
      scope: 'thread',
      initialMessages: [{ id: '2' }],
      initialHasMore: true,
      initialEndCursor: 'old',
      fetchPage,
      loadError: 'Load failed',
    }),
  )
  return { result, fetchPage }
}

describe('thread refresh after a write', () => {
  it('keeps loaded history and the confirmed message when requests overlap', async () => {
    const { result, fetchPage } = setup()
    const refresh = result.current.refreshLatest
    fetchPage
      .mockResolvedValueOnce(page(['1', '2']))
      .mockResolvedValueOnce(page(['2', '3', '4'], 'cursor'))
    await act(() => result.current.handleLoadMore())
    act(() => result.current.setMessages(prev => [...prev, { id: '4' }]))
    await act(() => refresh())
    expect(result.current.messages.map(m => m.id)).toEqual(['1', '2', '3', '4'])
    expect(result.current.hasMore).toBe(false)
  })

  it('restarts pagination across a gap and ignores a stale older page', async () => {
    const { result, fetchPage } = setup()
    const pending = Promise.withResolvers<ReturnType<typeof page>>()
    fetchPage
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(page(['5', '6'], 'gap'))
      .mockResolvedValueOnce(page(['3', '4'], 'more'))
    let older: Promise<void>
    act(() => {
      older = result.current.handleLoadMore()
    })
    await act(() => result.current.refreshLatest())
    pending.resolve(page(['1']))
    await act(() => older)
    await act(() => result.current.handleLoadMore())
    expect(fetchPage).toHaveBeenLastCalledWith('gap')
    expect(result.current.messages.map(m => m.id)).toEqual(['3', '4', '5', '6'])
  })

  it('keeps a confirmed send when the follow-up read fails', async () => {
    const { result, fetchPage } = setup()
    const failure = new Error('Offline')
    fetchPage.mockRejectedValueOnce(failure)
    const refresh = result.current.refreshLatest
    act(() => result.current.setMessages(prev => [...prev, { id: '3' }]))
    await act(() => refresh())
    expect(onError).toHaveBeenCalledWith(failure, { fallback: 'Load failed' })
    expect(result.current.messages.map(m => m.id)).toEqual(['2', '3'])
  })
})

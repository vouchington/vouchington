import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { deletePost } from '@/lib/api/client/post-mutations'
import { onSuccess } from '@/lib/on-error'
import { useDeletePost } from '../use-delete-post'

const refresh = vi.fn<VitestLooseMock>()
const push = vi.fn<VitestLooseMock>()
vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ push, refresh }),
    }) as unknown as typeof import('next/navigation'),
)
vi.mock(import('@/lib/api/client/post-mutations'), () => ({ deletePost: vi.fn<VitestLooseMock>() }))
vi.mock(import('@/lib/on-error'), () => ({
  default: vi.fn<VitestLooseMock>(),
  onSuccess: vi.fn<VitestLooseMock>(),
}))

describe('post menu deletion', () => {
  beforeEach(() => vi.clearAllMocks())
  it('leaves the post available for an explicit second Delete after community removal', async () => {
    vi.mocked(deletePost)
      .mockResolvedValueOnce({ outcome: 'removed_from_community' })
      .mockResolvedValueOnce({ outcome: 'deleted' })
    const deleted = vi.fn<() => void>()
    const removed = vi.fn<() => void>()
    const { result, rerender } = renderHook(
      (observed: boolean) => useDeletePost('post-id', deleted, removed, observed),
      { initialProps: false },
    )
    await act(() => result.current.handleDelete())
    expect(onSuccess).toHaveBeenCalledWith(
      'Post removed from the community. Its author can appeal. To delete it for good, delete it again.',
    )
    expect(refresh).toHaveBeenCalledOnce()
    expect(removed).toHaveBeenCalledOnce()
    expect(deleted).not.toHaveBeenCalled()
    expect(push).not.toHaveBeenCalled()
    expect(deletePost).toHaveBeenCalledExactlyOnceWith('post-id')
    rerender(true)
    await act(() => result.current.handleDelete())
    expect(onSuccess).toHaveBeenLastCalledWith('Post deleted')
    expect(deletePost).toHaveBeenLastCalledWith('post-id', true)
    expect(deleted).toHaveBeenCalledOnce()
    expect(push).toHaveBeenCalledWith('/')
  })
})

import {
  mockBookmarkEntity,
  mockUnbookmarkEntity,
  mockGetEntityBookmarks,
  mockToastError,
} from '@/test-helpers/components/shared/entity-bookmark-button.mock-support'
import { act, fireEvent, render, screen } from '@testing-library/react'

import type { ReactNode } from 'react'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { EntityBookmarkButton } from '../entity-bookmark-button'

vi.mock(
  import('@/components/ui/tooltip'),
  () =>
    ({
      Tooltip: ({ children }: { children: ReactNode }) => <div>{children}</div>,
      TooltipContent: ({ children }: { children: ReactNode }) => (
        <span role='tooltip'>{children}</span>
      ),
      TooltipProvider: ({ children }: { children: ReactNode }) => <div>{children}</div>,
      TooltipTrigger: ({ children }: { children: ReactNode; asChild?: boolean }) => (
        <div>{children}</div>
      ),
    }) as unknown as typeof import('@/components/ui/tooltip'),
)

vi.mock(
  import('../entity-action-icons'),
  () =>
    ({
      EntityActionIcons: {
        proxyFollow: () => <svg data-testid='proxy-follow-icon' />,
      },
    }) as unknown as typeof import('../entity-action-icons'),
)

describe('EntityBookmarkButton', () => {
  beforeEach(() => {
    mockBookmarkEntity.mockReset()
    mockUnbookmarkEntity.mockReset()
    mockGetEntityBookmarks.mockReset()
    mockToastError.mockReset()
  })

  it('loads initial bookmark state when not provided', async () => {
    mockGetEntityBookmarks.mockResolvedValue({ bookmarks: { subscribe_posts: true } })

    render(
      <EntityBookmarkButton
        entityType='topic'
        entityId='topic-1'
        predicate='subscribe_posts'
        inactiveLabel='Subscribe to Posts'
        activeLabel='Subscribed to Posts'
      />,
    )

    await act(async () => {
      await mockGetEntityBookmarks.mock.results.at(-1)!.value
    })
    expect(screen.getByRole('button', { name: 'Subscribed to Posts' })).toBeInTheDocument()
    expect(mockGetEntityBookmarks).toHaveBeenCalledWith('topic', 'topic-1')
  })

  it('optimistically subscribes and unsubscribes', async () => {
    mockBookmarkEntity.mockResolvedValue(undefined)
    mockUnbookmarkEntity.mockResolvedValue(undefined)

    render(
      <EntityBookmarkButton
        entityType='post'
        entityId='post-1'
        predicate='subscribe'
        inactiveLabel='Subscribe'
        activeLabel='Subscribed'
        initialActive={false}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Subscribe' }))

    await act(async () => {
      await mockBookmarkEntity.mock.results.at(-1)!.value
    })
    expect(mockBookmarkEntity).toHaveBeenCalledWith('post', 'post-1', 'subscribe')

    expect(screen.getByRole('button', { name: 'Subscribed' })).toBeEnabled()

    fireEvent.click(screen.getByRole('button', { name: 'Subscribed' }))

    await act(async () => {
      await mockUnbookmarkEntity.mock.results.at(-1)!.value
    })
    expect(mockUnbookmarkEntity).toHaveBeenCalledWith('post', 'post-1', 'subscribe')
  })

  it('renders an optional semantic icon before the label', () => {
    render(
      <EntityBookmarkButton
        entityType='community'
        entityId='community-1'
        predicate='proxy_follow'
        inactiveLabel='Virtually Follow'
        activeLabel='Virtually Following'
        iconKey='proxyFollow'
        initialActive={false}
      />,
    )

    expect(screen.getByRole('button', { name: 'Virtually Follow' })).toContainElement(
      screen.getByTestId('proxy-follow-icon'),
    )
  })

  it('reconciles optimistic state when server props change', async () => {
    mockBookmarkEntity.mockResolvedValue(undefined)

    const { rerender } = render(
      <EntityBookmarkButton
        entityType='post'
        entityId='post-1'
        predicate='subscribe'
        inactiveLabel='Subscribe'
        activeLabel='Subscribed'
        initialActive={false}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Subscribe' }))

    expect(screen.getByRole('button', { name: 'Subscribed' })).toBeInTheDocument()
    await act(async () => {
      await mockBookmarkEntity.mock.results.at(-1)!.value
    })

    rerender(
      <EntityBookmarkButton
        entityType='post'
        entityId='post-1'
        predicate='subscribe'
        inactiveLabel='Subscribe'
        activeLabel='Subscribed'
        initialActive
      />,
    )

    expect(screen.getByRole('button', { name: 'Subscribed' })).toBeInTheDocument()

    rerender(
      <EntityBookmarkButton
        entityType='post'
        entityId='post-1'
        predicate='subscribe'
        inactiveLabel='Subscribe'
        activeLabel='Subscribed'
        initialActive={false}
      />,
    )

    expect(screen.getByRole('button', { name: 'Subscribe' })).toBeInTheDocument()
  })

  it('resets display state immediately when the entity changes', async () => {
    mockGetEntityBookmarks.mockReturnValue(
      new Promise(() => {
        // Keep the new entity in loading state so stale state would stay visible.
      }),
    )

    const { rerender } = render(
      <EntityBookmarkButton
        entityType='post'
        entityId='post-1'
        predicate='subscribe'
        inactiveLabel='Subscribe'
        activeLabel='Subscribed'
        initialActive
      />,
    )

    expect(screen.getByRole('button', { name: 'Subscribed' })).toBeInTheDocument()

    rerender(
      <EntityBookmarkButton
        entityType='post'
        entityId='post-2'
        predicate='subscribe'
        inactiveLabel='Subscribe'
        activeLabel='Subscribed'
      />,
    )

    expect(screen.getByRole('button', { name: 'Subscribe' })).toBeDisabled()
  })

  it('ignores failed toggle rollbacks after the entity changes', async () => {
    let rejectBookmark: ((reason?: unknown) => void) | undefined
    mockBookmarkEntity.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectBookmark = reject
        }),
    )

    const { rerender } = render(
      <EntityBookmarkButton
        entityType='post'
        entityId='post-1'
        predicate='subscribe'
        inactiveLabel='Subscribe'
        activeLabel='Subscribed'
        initialActive={false}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Subscribe' }))

    expect(screen.getByRole('button', { name: 'Subscribed' })).toBeInTheDocument()

    rerender(
      <EntityBookmarkButton
        entityType='post'
        entityId='post-2'
        predicate='subscribe'
        inactiveLabel='Subscribe'
        activeLabel='Subscribed'
        initialActive={false}
      />,
    )

    await act(async () => {
      rejectBookmark?.(new Error('request failed'))
      await mockBookmarkEntity.mock.results.at(-1)!.value.catch(() => undefined)
    })

    expect(screen.getByRole('button', { name: 'Subscribe' })).toBeInTheDocument()
  })

  it('retries only the block read until the server confirms the relationship', async () => {
    const onChange = vi.fn<(blocked: boolean) => void>()
    mockBookmarkEntity.mockRejectedValueOnce(new Error('Lost reply'))
    mockGetEntityBookmarks
      .mockRejectedValueOnce(new Error('Offline'))
      .mockRejectedValueOnce(new Error('Still offline'))
      .mockResolvedValueOnce({ bookmarks: {} })
    render(
      <EntityBookmarkButton
        entityType='user'
        entityId='member'
        preset='block'
        initialActive={false}
        onChange={onChange}
      />,
    )
    await act(async () => {
      fireEvent.click(screen.getByRole('button'))
    })
    const retry = screen.getByRole('button', { name: 'Block status unknown. Check again' })
    expect(retry).not.toHaveAttribute('aria-pressed')
    await act(async () => {
      fireEvent.click(retry)
    })
    expect(retry).toBeEnabled()
    expect(onChange).not.toHaveBeenCalled()
    await act(async () => {
      fireEvent.click(retry)
    })
    expect(screen.getByRole('button')).toHaveAttribute('aria-pressed', 'false')
    expect(onChange).toHaveBeenCalledWith(false)
    expect(mockBookmarkEntity).toHaveBeenCalledTimes(1)
    expect(mockGetEntityBookmarks).toHaveBeenCalledTimes(3)
  })
})

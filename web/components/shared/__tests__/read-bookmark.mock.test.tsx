import '@/test-helpers/i18n/mock-json-messages'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import {
  mockBookmarkEntity,
  mockUnbookmarkEntity,
} from '@/test-helpers/components/shared/entity-bookmark-button.mock-support'
import { OpenedReadBookmark, MarkUnreadButton } from '../read-bookmark'
import { UnreadFilter } from '../unread-filter'
import { useReadBookmark } from '../use-read-bookmark'
import { AuthContext } from '@/lib/auth/context'

const { push, search } = vi.hoisted(() => ({
  push: vi.fn<VitestLooseMock>(),
  search: new URLSearchParams(),
}))
vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ push }),
      useSearchParams: () => search,
    }) as unknown as typeof import('next/navigation'),
)

const viewer = { currentUser: { id: 'reader' } as never, isAuthenticated: true }

function ListCopy() {
  const { read, setRead } = useReadBookmark('post', 'post-a', false)
  return (
    <MarkUnreadButton
      read={read}
      onClear={() => setRead(false)}
    />
  )
}

describe('read bookmarks', () => {
  it('synchronizes the open item with its list and lets the reader undo it', async () => {
    mockBookmarkEntity.mockResolvedValue({})
    mockUnbookmarkEntity.mockResolvedValue({})
    render(
      <AuthContext value={viewer}>
        <ListCopy />
        <OpenedReadBookmark
          type='post'
          id='post-a'
          initialRead={false}
        />
      </AuthContext>,
    )
    const buttons = await screen.findAllByRole('button', { name: 'Mark unread' })
    expect(buttons).toHaveLength(2)
    expect(mockBookmarkEntity).toHaveBeenCalledExactlyOnceWith('post', 'post-a', 'read')
    fireEvent.click(buttons[0]!)
    await waitFor(() => expect(screen.queryAllByRole('button')).toHaveLength(0))
    expect(mockUnbookmarkEntity).toHaveBeenCalledExactlyOnceWith('post', 'post-a', 'read')
  })

  it.each([
    ['q=books&after=old', '?q=books&unread=1'],
    ['unread=1&after=old', ''],
  ])('resets the cursor when toggling %s', (query, suffix) => {
    search.delete('unread')
    search.delete('q')
    for (const [name, value] of new URLSearchParams(query)) search.set(name, value)
    render(
      <AuthContext value={viewer}>
        <UnreadFilter />
      </AuthContext>,
    )
    fireEvent.click(screen.getByRole('checkbox'))
    expect(push).toHaveBeenLastCalledWith(window.location.pathname + suffix, { scroll: false })
  })
})

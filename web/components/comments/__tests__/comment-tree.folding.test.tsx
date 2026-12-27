import { fireEvent, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import {
  makeComment,
  makeData,
  renderWithAuth,
} from '@/test-helpers/components/comment-tree-fixtures'
import type { User } from '@/types/user'
import { CommentTree } from '../comment-tree'

function renderThread(reason: 'blocked' | 'muted', anonymous = false, signedIn = true) {
  const parent = {
    ...makeComment('1', 'root-1', 'alice'),
    is_anonymous: anonymous,
    comment_fold_reason: reason,
  }
  return renderWithAuth(
    <CommentTree
      data={makeData([parent, makeComment('2', '1', 'bob')])}
      rootPostId='root-1'
      rootPostType='discussion'
      rootLockedAt={null}
      isAdmin={false}
      hideDownCount={false}
    />,
    signedIn ? ({ id: 'reader' } as User) : null,
  )
}

describe('Comment folding', () => {
  it.each(['blocked', 'muted'] as const)(
    'reveals a %s comment for this view and leaves replies visible',
    reason => {
      const view = renderThread(reason)
      expect(screen.getByText(`Comment from someone you ${reason}`)).toBeVisible()
      expect(screen.queryByText(/Comment 1/)).toBeNull()
      expect(screen.getByText(/Comment 2/)).toBeVisible()
      fireEvent.click(screen.getByRole('button', { name: 'Show comment' }))
      expect(screen.getByText(/Comment 1/)).toBeVisible()
      view.unmount()
      renderThread(reason)
      expect(screen.queryByText(/Comment 1/)).toBeNull()
    },
  )

  it.each([
    [true, true],
    [false, false],
  ])('shows the full comment for anonymous=%s signedIn=%s', (anonymous, signedIn) => {
    renderThread('blocked', anonymous, signedIn)
    expect(screen.getByText(/Comment 1/)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Show comment' })).toBeNull()
  })
})

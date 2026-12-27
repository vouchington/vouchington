import { fireEvent, render, screen } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import {
  makeComment,
  makeData,
  renderWithAuth,
} from '@/test-helpers/components/comment-tree-fixtures'
import type { User } from '@/types/user'
import { CommentPermalink } from '../comment-permalink'
import { useTranslations } from '@/lib/i18n/use-translations'

function Page({ readerId = 'reader' }: { readerId?: string }) {
  const root = makeComment('root-1', 'root', 'reader')
  const parent = { ...makeComment('1', root.id, 'alice'), comment_fold_reason: 'blocked' as const }
  const target = { ...makeComment('2', '1', 'bob'), comment_fold_reason: 'muted' as const }
  return (
    <CommentPermalink
      readerId={readerId}
      rootPost={root}
      rootPostId={root.id}
      rootPostType='discussion'
      ancestors={makeData([parent, target])}
      descendants={null}
      targetCommentId='2'
      isAdmin={false}
      hideDownCount={false}
      t={useTranslations()}
    />
  )
}
describe('Comment permalink folding', () => {
  it('preserves a reveal on refresh and resets it for a different reader', () => {
    const view = render(<Page />)
    fireEvent.click(screen.getAllByRole('button', { name: 'Show comment' })[1]!)
    view.rerender(<Page />)
    expect(screen.getByText(/Comment 2/)).toBeVisible()
    view.rerender(<Page readerId='another' />)
    expect(screen.queryByText(/Comment 2/)).toBeNull()
  })
  it('reveals a permalink target independently of its earlier reply', () => {
    renderWithAuth(<Page />, { id: 'reader' } as User)
    expect(screen.queryByText(/Comment 1/)).toBeNull()
    expect(screen.queryByText(/Comment 2/)).toBeNull()
    const buttons = screen.getAllByRole('button', { name: 'Show comment' })
    fireEvent.click(buttons[1]!)
    expect(screen.getByText(/Comment 2/)).toBeVisible()
    expect(screen.queryByText(/Comment 1/)).toBeNull()
    fireEvent.click(buttons[0]!)
    expect(screen.getByText(/Comment 1/)).toBeVisible()
  })
})

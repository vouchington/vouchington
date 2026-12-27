import { fireEvent, screen } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import {
  makeComment,
  makeData,
  renderWithAuth,
} from '@/test-helpers/components/comment-tree-fixtures'
import type { User } from '@/types/user'
import { CommentPermalink } from '../comment-permalink'
import { useTranslations } from '@/lib/i18n/use-translations'

function Page() {
  const root = makeComment('root-1', 'root', 'reader')
  const parent = { ...makeComment('1', root.id, 'alice'), comment_fold_reason: 'blocked' as const }
  const target = { ...makeComment('2', '1', 'bob'), comment_fold_reason: 'muted' as const }
  return (
    <CommentPermalink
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

  it('omits a quote from a folded source while keeping the reply and attribution', () => {
    const parent = {
      ...makeComment('1', 'root-1', 'alice'),
      comment_fold_reason: 'blocked' as const,
    }
    const target = makeComment('2', '1', 'bob')
    const data = makeData([parent, target])
    data.markdown_to_html!['2'] =
      '<blockquote><p>Hidden text</p></blockquote><p><a href="/discussion/root-1/comment/1">→ view comment</a></p><p>My answer</p>'
    function QuotedPage() {
      return (
        <CommentPermalink
          rootPost={makeComment('root-1', 'root', 'reader')}
          rootPostId='root-1'
          rootPostType='discussion'
          ancestors={data}
          descendants={null}
          targetCommentId='2'
          isAdmin={false}
          hideDownCount={false}
          t={useTranslations()}
        />
      )
    }
    renderWithAuth(<QuotedPage />, { id: 'reader' } as User)
    expect(screen.queryByText(/Hidden text/)).toBeNull()
    expect(screen.getByText(/My answer/)).toHaveTextContent('view comment')
  })
})

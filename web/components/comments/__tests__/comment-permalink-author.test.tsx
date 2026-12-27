import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import {
  makeComment,
  makeData,
  renderWithAuth,
} from '@/test-helpers/components/comment-tree-fixtures'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { Post } from '@/types/posts'
import { CommentPermalink } from '../comment-permalink'

function Page({ parent, target }: { parent: Post; target: Post }) {
  const root = makeComment('root-1', 'root', 'reader')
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

const unnamed = { __entity_type: 'user', id: 'user-1', username: null } as Post['created_by']

describe('Comment permalink author', () => {
  // A removed comment shows its label twice: as the author and in place of its text.
  it.each<[string, Partial<Post>, string, number]>([
    ['a username', {}, 'alice', 1],
    ['no name', { created_by: unnamed }, 'Unnamed user', 1],
    [
      'no name, seen by the anonymous author',
      { created_by: unnamed, is_anonymous: true },
      'Unnamed user',
      1,
    ],
    ['a deleted account', { created_by: null }, 'Deleted user', 1],
    ['an anonymous author', { created_by: null, is_anonymous: true }, 'Anonymous', 1],
    ['a removed comment', { created_by: null, placeholder_state: 'deleted' }, '[deleted]', 2],
  ])('labels %s on the comment and on an earlier reply', (_name, overrides, label, count) => {
    const parent = { ...makeComment('1', 'root-1', 'alice'), ...overrides }
    const target = { ...makeComment('2', '1', 'alice'), ...overrides }

    renderWithAuth(
      <Page
        parent={parent}
        target={target}
      />,
      null,
    )

    expect(screen.getByRole('link', { name: label })).toHaveAttribute(
      'href',
      '/discussion/root-1/comment/1',
    )
    expect(screen.getAllByText(label)).toHaveLength(count * 2)
  })
})

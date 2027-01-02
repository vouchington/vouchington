import { use } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { PublishedCommentChange } from '@/components/comments/published-comment-change'
import { DiscussionTabs } from '../discussion-tabs'

function PublishedReply({
  id,
  action = 'deleted',
  createdAt = '2026-01-01',
  archivedAt = null,
}: {
  id: string
  action?: 'added' | 'deleted'
  createdAt?: string
  archivedAt?: string | null
}) {
  const recordChange = use(PublishedCommentChange)
  return (
    <button
      type='button'
      onClick={() => recordChange?.(action, { id, created_at: createdAt, archived_at: archivedAt })}
    >
      {action === 'added' ? 'add ' : ''}
      {id}
    </button>
  )
}

function discussion(
  count: number | null,
  audience: React.ComponentProps<typeof DiscussionTabs>['audience'] = {
    privacy: 'public',
    broadcast: 'everyone',
    archived_at: null,
  },
) {
  return (
    <DiscussionTabs
      audience={audience}
      snapshot={{ count, updatedAt: '2026-02-01' }}
      postType='discussion'
      postId='root'
      isAuthenticated
    >
      <PublishedReply id='first' />
      <PublishedReply
        id='archived'
        archivedAt='2026-01-15'
      />
      <PublishedReply id='second' />
      <PublishedReply
        id='later'
        createdAt='2026-03-01'
      />
      <PublishedReply
        id='admin'
        action='added'
        createdAt='2026-03-01'
      />
      <PublishedReply
        id='admin'
        createdAt='2026-03-01'
      />
    </DiscussionTabs>
  )
}

describe('DiscussionTabs', () => {
  it('counts each deletion once until the next server render, including an equal total', () => {
    const { rerender } = render(discussion(2))
    const first = screen.getByText('first')
    fireEvent.click(first)
    fireEvent.click(first)
    expect(screen.getByText('Comments (1)')).toBeVisible()
    fireEvent.click(screen.getByText('second'))
    expect(screen.getByText('Comments (0)')).toBeVisible()
    rerender(discussion(2))
    expect(screen.getByText('Comments (2)')).toBeVisible()
    fireEvent.click(screen.getByText('first'))
    expect(screen.getByText('Comments (1)')).toBeVisible()
  })

  it('balances a new approved reply and ignores a later page creation outside the baseline', () => {
    render(discussion(1))
    fireEvent.click(screen.getByText('add admin'))
    expect(screen.getByText('Comments (2)')).toBeVisible()
    fireEvent.click(screen.getByText('admin'))
    fireEvent.click(screen.getByText('later'))
    expect(screen.getByText('Comments (1)')).toBeVisible()
  })

  it('does not subtract an archived reply from a published sibling total', () => {
    render(discussion(1))
    fireEvent.click(screen.getByText('archived'))
    expect(screen.getByText('Comments (1)')).toBeVisible()
  })

  it('ignores approved replies under an archived discussion', () => {
    render(discussion(0, { privacy: 'public', broadcast: 'everyone', archived_at: '2026-01-15' }))
    fireEvent.click(screen.getByText('add admin'))
    expect(screen.getByText('Comments (0)')).toBeVisible()
  })

  it.each([
    { privacy: 'private', broadcast: 'users' },
    { privacy: 'private', broadcast: 'everyone' },
    { privacy: 'public', broadcast: 'users' },
  ] as const)(
    'keeps public totals unchanged for $privacy roots broadcast to $broadcast',
    audience => {
      render(discussion(0, { ...audience, archived_at: null }))
      fireEvent.click(screen.getByText('add admin'))
      expect(screen.getByText('Comments (0)')).toBeVisible()
      fireEvent.click(screen.getByText('admin'))
      expect(screen.getByText('Comments (0)')).toBeVisible()
    },
  )

  it('leaves the comments tab absent when there is no thread', () => {
    render(discussion(null))
    expect(screen.queryByText(/Comments/)).toBeNull()
  })

  it('keeps a capped total as a minimum after this viewer deletes a reply', () => {
    render(
      <DiscussionTabs
        audience={{ privacy: 'public', broadcast: 'everyone', archived_at: null }}
        snapshot={{ count: 1000, capped: true, updatedAt: '2026-02-01' }}
        postType='discussion'
        postId='root'
        isAuthenticated
      >
        <PublishedReply id='first' />
      </DiscussionTabs>,
    )
    expect(screen.getByText('Comments (1K+)')).toBeVisible()
    fireEvent.click(screen.getByText('first'))
    expect(screen.getByText('Comments (1K+)')).toBeVisible()
  })
})

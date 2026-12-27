import { use } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { PublishedCommentDeleted } from '@/components/comments/published-comment-deleted'
import { DiscussionTabs } from '../discussion-tabs'

function PublishedReply({ id }: { id: string }) {
  const recordDeletion = use(PublishedCommentDeleted)
  return (
    <button
      type='button'
      onClick={() => recordDeletion?.(id)}
    >
      {id}
    </button>
  )
}

function discussion(count: number | null) {
  return (
    <DiscussionTabs
      snapshot={{ count }}
      postType='discussion'
      postId='root'
      isAuthenticated
    >
      <PublishedReply id='first' />
      <PublishedReply id='second' />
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

  it('leaves the comments tab absent when there is no thread', () => {
    render(discussion(null))
    expect(screen.queryByText(/Comments/)).toBeNull()
  })
})

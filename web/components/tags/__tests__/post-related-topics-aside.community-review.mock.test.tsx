import '@/test-helpers/i18n/mock-json-messages'
import { Suspense } from 'react'
import { act, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { EntityRelationsResponse } from '@/lib/api/entity-relations'
import type { Post } from '@/types/posts'
import { PostRelatedTopicsAsideStreaming } from '../post-related-topics-aside-streaming'

const { mockManageTagsDialog, mockTagList } = vi.hoisted(() => ({
  mockManageTagsDialog: vi.fn<VitestLooseMock>(),
  mockTagList: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('../manage-tags-dialog'), () => ({
  ManageTagsDialog: (props: { showVoting?: boolean }) => {
    mockManageTagsDialog(props.showVoting)
    return <div data-testid='manage-tags-dialog' />
  },
}))
vi.mock(import('../paginated-entity-tag-list'), () => ({
  PaginatedEntityTagList: ({ showVoting }: { showVoting: boolean }) => {
    mockTagList(showVoting)
    return <div data-testid='relation-list' />
  },
}))

const post = { id: 'post-1', slug: 'waiting-post' } as unknown as Post

const response: EntityRelationsResponse = {
  results: [{ __entity_type: 'entity_relation', id: 'rel-1' }],
  page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
  entity_relations: {
    'rel-1': {
      id: 'rel-1',
      object_id: 'topic-1',
      created_at: '2026-01-01T00:00:00.000Z',
      created_by_id: 'user-1',
      object_data: { id: 'topic-1' },
    },
  },
}

describe('related topics of a waiting post', () => {
  it('keeps tag management and offers no voting', async () => {
    const responsePromise = Promise.resolve(response)

    await act(async () => {
      render(
        <Suspense fallback={null}>
          <PostRelatedTopicsAsideStreaming
            post={post}
            responsePromise={responsePromise}
            showVoting={false}
          />
        </Suspense>,
      )
      await responsePromise
    })

    expect(screen.getByTestId('manage-tags-dialog')).toBeInTheDocument()
    expect(mockManageTagsDialog).toHaveBeenLastCalledWith(false)
    expect(mockTagList).toHaveBeenLastCalledWith(false)
  })
})

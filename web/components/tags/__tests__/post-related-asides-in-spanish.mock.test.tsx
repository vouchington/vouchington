import { createTranslator } from '@ts-shared/ui-messages'
import { esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getEntityRelations } from '@/lib/api/server'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getTranslations } from '@/lib/i18n/get-translations'
import { PostRelatedPostsAside } from '../post-related-posts-aside'
import { PostRelatedTopicsAside } from '../post-related-topics-aside'
import { PostRelatedUrlsAside } from '../post-related-urls-aside'
import type { Post } from '@/types/posts'

vi.mock(import('@/lib/i18n/get-translations'), () => ({
  getTranslations: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/server'), () => ({ getEntityRelations: vi.fn<VitestLooseMock>() }))
vi.mock(import('../tag-list'), () => ({ TagList: () => <div /> }))
vi.mock(import('../paginated-entity-tag-list'), () => ({ PaginatedEntityTagList: () => <div /> }))
vi.mock(import('../manage-tags-dialog'), () => ({ ManageTagsDialog: vi.fn<VitestLooseMock>() }))

const post = { id: 'post-1', slug: 'test-post', post_type: 'discussion' } as unknown as Post

describe('related boxes on a post in Spanish', () => {
  beforeEach(() => {
    vi.mocked(getTranslations).mockResolvedValue(createTranslator('es', esMessages))
    vi.mocked(getCurrentUser).mockResolvedValue(null)
    vi.mocked(getEntityRelations).mockResolvedValue({
      results: [{ __entity_type: 'entity_relation', id: 'rel-1' }],
      page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
      entity_relations: {
        'rel-1': {
          id: 'rel-1',
          object_id: 'object-1',
          created_at: '2026-01-01T00:00:00.000Z',
          created_by_id: 'user-1',
          object_data: { id: 'object-1' },
        },
      },
    })
  })

  it.each([
    ['posts', PostRelatedPostsAside, 'Publicaciones relacionadas'],
    ['topics', PostRelatedTopicsAside, 'Categorías'],
    ['links', PostRelatedUrlsAside, 'Enlaces relacionados'],
  ] as const)('shows the heading of related %s', async (_kind, Aside, heading) => {
    render(await Aside({ post }))

    expect(screen.getByText(heading)).toBeInTheDocument()
  })
})

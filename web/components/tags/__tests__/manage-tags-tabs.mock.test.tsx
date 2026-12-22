import '@/test-helpers/i18n/mock-json-messages'
import { renderWhileTranslationsPend } from '@/test-helpers/i18n/read-before-translations'
import { describe, expect, it, vi } from 'vitest'
import { ManageTagsTabs } from '../manage-tags-tabs'

vi.mock(import('../manage-tags-content'), () => ({ ManageTagsContent: () => <div /> }))
const { mockGetCurrentUser, mockGetPublisherTypes } = vi.hoisted(() => ({
  mockGetCurrentUser: vi.fn<VitestLooseMock>(),
  mockGetPublisherTypes: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/auth/get-current-user'), () => ({ getCurrentUser: mockGetCurrentUser }))
vi.mock(import('@/lib/api/server'), () => ({ getEntityRelations: vi.fn<VitestLooseMock>() }))
vi.mock(import('@/lib/api/server/topics'), () => ({ getPublisherTypes: mockGetPublisherTypes }))
vi.mock(import('next/headers'), () => ({
  headers: async () =>
    new Headers({ 'x-pathname': '/topic/cards/tags/topic', 'x-search': 'page=2' }),
}))
vi.mock(import('next/navigation'), () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`)
  },
}))

describe('ManageTagsTabs signed-out redirects', () => {
  it('returns signed-out visitors to the selected topic tag tab and page', async () => {
    mockGetCurrentUser.mockResolvedValue(null)
    await expect(
      ManageTagsTabs({ entityType: 'topic', entityId: 'cards', tabs: [], activeTab: 'topic' }),
    ).rejects.toThrow('redirect:/login?next=%2Ftopic%2Fcards%2Ftags%2Ftopic%3Fpage%3D2')
  })
})

describe('read ordering', () => {
  it('starts the publisher types read before translations resolve', async () => {
    mockGetCurrentUser.mockResolvedValue({ id: 'user-1', roles: [] })
    await renderWhileTranslationsPend(mockGetPublisherTypes, () =>
      ManageTagsTabs({
        entityType: 'topic',
        entityId: 'cards',
        tabs: [
          {
            label: 'extracted.tags.tagRelationConfigs.publisherType_9b943044',
            value: 'publisher_type',
            predicate: 'publisher_type',
            objectType: 'topic',
          },
        ],
        activeTab: 'publisher_type',
      }),
    )

    expect(mockGetPublisherTypes).toHaveBeenCalled()
  })
})

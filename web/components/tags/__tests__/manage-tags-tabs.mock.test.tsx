import { describe, expect, it, vi } from 'vitest'
import { ManageTagsTabs } from '../manage-tags-tabs'

vi.mock(import('@/lib/auth/get-current-user'), () => ({ getCurrentUser: async () => null }))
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
    await expect(
      ManageTagsTabs({ entityType: 'topic', entityId: 'cards', tabs: [], activeTab: 'topic' }),
    ).rejects.toThrow('redirect:/login?next=%2Ftopic%2Fcards%2Ftags%2Ftopic%3Fpage%3D2')
  })
})

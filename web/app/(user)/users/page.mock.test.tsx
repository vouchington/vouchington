import '@/test-helpers/i18n/mock-json-messages'
import { describe, expect, it, vi } from 'vitest'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getUsersSearchResults } from '@/lib/api/server'
import UsersPage from './page'

vi.mock(
  import('next/headers'),
  () =>
    ({
      headers: async () => new Headers({ 'x-pathname': '/users', 'x-search': 'q=alice' }),
    }) as unknown as typeof import('next/headers'),
)

vi.mock(import('@/lib/auth/get-current-user'), () => ({ getCurrentUser: vi.fn<VitestLooseMock>() }))
vi.mock(import('@/lib/api/server'), () => ({ getUsersSearchResults: vi.fn<VitestLooseMock>() }))

describe('UsersPage', () => {
  it('redirects before searching when signed out', async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(null)
    await expect(UsersPage({ searchParams: Promise.resolve({ q: 'alice' }) })).rejects.toThrow(
      'NEXT_REDIRECT',
    )
    expect(getUsersSearchResults).not.toHaveBeenCalled()
  })

  it('searches for the trimmed username only when a query is present', async () => {
    vi.mocked(getCurrentUser, { partial: true }).mockResolvedValue({ id: 'viewer', roles: [] })
    await UsersPage({ searchParams: Promise.resolve({ q: '  ' }) })
    expect(getUsersSearchResults).not.toHaveBeenCalled()
    await UsersPage({ searchParams: Promise.resolve({ q: ' alice ' }) })
    expect(getUsersSearchResults).toHaveBeenCalledExactlyOnceWith({ q: 'alice', limit: 25 })
  })
})

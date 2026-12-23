import '@/test-helpers/i18n/mock-json-messages'
import { renderWhileTranslationsPend } from '@/test-helpers/i18n/read-before-translations'
import { describe, expect, it, vi } from 'vitest'
import AdminModlogPage from '../page'

const serverApiGetMock = vi.hoisted(() => vi.fn<VitestLooseMock>())
vi.mock(import('@/lib/auth/require-admin'), () => ({
  requireAdmin: vi.fn<VitestLooseMock>(),
}))
vi.mock(
  import('@/lib/api/server'),
  () =>
    ({
      serverApi: { get: serverApiGetMock },
    }) as unknown as typeof import('@/lib/api/server'),
)
vi.mock(import('@/components/ui/breadcrumb'), () => ({ Breadcrumbs: () => <nav /> }))
vi.mock(import('@/components/admin/admin-page-header'), () => ({
  AdminPageHeader: () => <header />,
}))
vi.mock(import('@/components/admin/admin-table-shell'), () => ({ AdminTableShell: () => <div /> }))
vi.mock(import('@/components/admin/admin-pagination'), () => ({ AdminPagination: () => <nav /> }))

describe('modlog read ordering', () => {
  it('starts the log read before translations resolve', async () => {
    await renderWhileTranslationsPend(serverApiGetMock, () =>
      AdminModlogPage({ searchParams: Promise.resolve({}) }),
    )

    expect(serverApiGetMock).toHaveBeenCalled()
  })
})

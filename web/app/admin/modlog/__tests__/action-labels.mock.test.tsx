import '@/test-helpers/i18n/mock-json-messages'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import AdminModlogPage from '../page'

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)
const requireAdminMock = vi.hoisted(() => vi.fn<VitestLooseMock>())
const serverApiGetMock = vi.hoisted(() => vi.fn<VitestLooseMock>())
vi.mock(import('@/lib/auth/require-admin'), () => ({
  requireAdmin: requireAdminMock,
}))
vi.mock(
  import('@/lib/api/server'),
  () =>
    ({
      serverApi: { get: serverApiGetMock },
    }) as unknown as typeof import('@/lib/api/server'),
)
vi.mock(import('@/components/ui/breadcrumb'), () => ({
  Breadcrumbs: () => <nav data-testid='breadcrumbs' />,
}))
vi.mock(import('@/components/admin/admin-page-header'), () => ({
  AdminPageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}))
vi.mock(import('@/components/admin/admin-table-shell'), () => ({
  AdminTableShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))
vi.mock(import('@/components/admin/admin-pagination'), () => ({
  AdminPagination: () => null,
}))
vi.mock(import('@/components/admin/modlog-filters'), () => ({
  ModlogFilters: ({ actorLabel }: { actorLabel?: string }) => <div>{actorLabel}</div>,
}))

const baseAction = {
  id: 'action-1',
  community_id: null,
  actor_user_id: 'user-1',
  action_type: 'ban',
  post_id: null,
  target_user_id: 'user-2',
  report_id: null,
  review_dispute_id: null,
  community_application_id: null,
  reason: 'Spam',
  metadata: {},
  created_at: '2026-06-01T10:00:00.000Z',
}

describe('AdminModlogPage action labels', () => {
  beforeEach(() => {
    requireAdminMock.mockReset().mockResolvedValue(undefined)
    serverApiGetMock.mockReset()
  })

  it('does not call a live account without a username deleted in the user filter', async () => {
    const actorId = '019f0000-0000-7000-8000-000000000001'
    serverApiGetMock.mockImplementation((path: string) =>
      Promise.resolve(
        path === '/api/v1/admin/modlog'
          ? { results: [], page_info: {}, moderator_actions: {}, users: {} }
          : { user: { id: actorId, username: null } },
      ),
    )
    render(await AdminModlogPage({ searchParams: Promise.resolve({ actor_user_id: actorId }) }))
    expect(screen.getByText('Unnamed user')).toBeVisible()
  })

  it('renders human-readable action labels instead of raw codes', async () => {
    serverApiGetMock.mockResolvedValue({
      results: [
        { __entity_type: 'moderator_action' as const, id: 'a-dismiss' },
        { __entity_type: 'moderator_action' as const, id: 'a-resolve' },
        { __entity_type: 'moderator_action' as const, id: 'a-escalate' },
        { __entity_type: 'moderator_action' as const, id: 'a-hold' },
      ],
      page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
      moderator_actions: {
        'a-dismiss': { ...baseAction, id: 'a-dismiss', action_type: 'dismiss_report' },
        'a-resolve': { ...baseAction, id: 'a-resolve', action_type: 'resolve_report' },
        'a-escalate': { ...baseAction, id: 'a-escalate', action_type: 'report_escalate' },
        'a-hold': { ...baseAction, id: 'a-hold', action_type: 'preservation_hold_place' },
      },
      users: { 'user-1': { id: 'user-1', username: 'moderator' } },
    })

    const { container } = render(await AdminModlogPage({ searchParams: Promise.resolve({}) }))

    for (const label of [
      'Dismiss report',
      'Resolve report',
      'Escalate report',
      'Place preservation hold',
    ]) {
      expect(screen.getByText(label)).toBeVisible()
    }
    for (const rawCode of [
      'dismiss_report',
      'resolve_report',
      'report_escalate',
      'preservation_hold_place',
    ]) {
      expect(container).not.toHaveTextContent(rawCode)
    }
  })

  it('includes the phase and outcome for staff operation entries', async () => {
    serverApiGetMock.mockResolvedValue({
      results: [
        { __entity_type: 'moderator_action' as const, id: 'op-requested' },
        { __entity_type: 'moderator_action' as const, id: 'op-succeeded' },
        { __entity_type: 'moderator_action' as const, id: 'op-failed' },
      ],
      page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
      moderator_actions: {
        'op-requested': {
          ...baseAction,
          id: 'op-requested',
          action_type: 'article_sync_run',
          metadata: { phase: 'requested' },
        },
        'op-succeeded': {
          ...baseAction,
          id: 'op-succeeded',
          action_type: 'article_sync_run',
          metadata: { phase: 'finished', outcome: 'succeeded' },
        },
        'op-failed': {
          ...baseAction,
          id: 'op-failed',
          action_type: 'backfill_run',
          metadata: { phase: 'finished', outcome: 'failed' },
        },
      },
      users: { 'user-1': { id: 'user-1', username: 'moderator' } },
    })

    render(await AdminModlogPage({ searchParams: Promise.resolve({}) }))

    expect(screen.getByText('Run article sync (requested)')).toBeVisible()
    expect(screen.getByText('Run article sync (succeeded)')).toBeVisible()
    expect(screen.getByText('Run backfill (failed)')).toBeVisible()
  })
})

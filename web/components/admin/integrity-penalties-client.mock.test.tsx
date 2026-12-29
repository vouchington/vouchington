import { fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import type {
  IntegrityPenaltiesState,
  IntegrityPenaltyRecord,
  IntegrityPenaltyStatus,
} from './use-integrity-penalties'

const { mockUseIntegrityPenalties } = vi.hoisted(() => ({
  mockUseIntegrityPenalties: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('./use-integrity-penalties'), async importOriginal => ({
  ...(await importOriginal()),
  useIntegrityPenalties: mockUseIntegrityPenalties,
}))

vi.mock(import('@/components/admin/admin-page-header'), () => {
  const AdminPageHeader: (typeof import('@/components/admin/admin-page-header'))['AdminPageHeader'] =
    ({ children, title }) => <header aria-label={title}>{children}</header>
  return { AdminPageHeader }
})

vi.mock(import('@/components/shared/infinite-scroll'), () => ({
  InfiniteScroll: ({
    children,
    hasNextPage,
    onLoadMore,
  }: {
    children: ReactNode
    hasNextPage: boolean
    onLoadMore: () => Promise<void | boolean>
  }) => (
    <>
      {children}
      {hasNextPage ? (
        <button
          type='button'
          onClick={() => {
            void onLoadMore()
          }}
        >
          Load next page
        </button>
      ) : null}
    </>
  ),
}))

vi.mock(
  import('@/components/ui/select'),
  () =>
    ({
      Select: ({
        children,
        onValueChange,
        value,
      }: {
        children: ReactNode
        onValueChange: (value: string) => void
        value: string
      }) => (
        <select
          aria-label='Penalty status'
          value={value}
          onChange={event => onValueChange(event.currentTarget.value)}
        >
          {children}
        </select>
      ),
      SelectContent: ({ children }: { children: ReactNode }) => children,
      SelectItem: ({ children, value }: { children: ReactNode; value: string }) => (
        <option value={value}>{children}</option>
      ),
      SelectTrigger: () => null,
      SelectValue: () => null,
    }) as unknown as typeof import('@/components/ui/select'),
)

interface MockIntegrityPenaltyRowProps<P extends IntegrityPenaltyRecord> {
  initialStatus: IntegrityPenaltyStatus
  penalty: P
  state: IntegrityPenaltiesState<P>
}

vi.mock(import('./integrity-penalty-row'), () => {
  const IntegrityPenaltyRow: (typeof import('./integrity-penalty-row'))['IntegrityPenaltyRow'] = <
    P extends IntegrityPenaltyRecord,
  >({
    penalty,
  }: MockIntegrityPenaltyRowProps<P>) => (
    <tr>
      <td>{penalty.id}</td>
    </tr>
  )
  return { IntegrityPenaltyRow }
})

import { IntegrityPenaltiesClient } from './integrity-penalties-client'

interface Penalty extends IntegrityPenaltyRecord {
  multiplier: number
}

type MockIntegrityPenaltiesState = IntegrityPenaltiesState<Penalty> & {
  clearError: Mock<() => void>
  loadMore: Mock<() => Promise<boolean>>
}

const penalty: Penalty = {
  id: 'penalty-1',
  user_id: 'user-1',
  user_username: 'recipient',
  user_display_name: null,
  user_is_deleted: false,
  creator_username: null,
  creator_display_name: null,
  creator_is_deleted: null,
  revoker_username: null,
  revoker_display_name: null,
  revoker_is_deleted: null,
  source_flag_type: null,
  reason: 'mass_report_campaign',
  source_flag_id: 'flag-1',
  created_by_id: 'admin-1',
  revoked_at: null,
  revoked_by_id: null,
  created_at: '2026-01-01T00:00:00.000Z',
  multiplier: 2,
}

const initialData = {
  results: [penalty],
  page_info: { has_next_page: true, end_cursor: 'cursor-1', start_cursor: null },
}

function makeState(
  overrides: Partial<Omit<MockIntegrityPenaltiesState, 'clearError' | 'loadMore'>> = {},
): MockIntegrityPenaltiesState {
  const clearError = vi.fn<() => void>()
  const loadMore = vi.fn<() => Promise<boolean>>().mockResolvedValue(true)
  const state = {
    pages: [initialData],
    penalties: [penalty],
    hasNextPage: true,
    endCursor: 'cursor-1',
    fetchError: null,
    clearError,
    loadMore,
    replaceFirstPage: vi.fn<VitestLooseMock>(),
    refreshLoadedPages: vi.fn<VitestLooseMock>(),
    resetToFirstPage: vi.fn<VitestLooseMock>(),
    loadingMore: false,
    actionErrors: {},
    actionLoading: {},
    confirming: {},
    handleRefresh: vi.fn<VitestLooseMock>(),
    handleStatusChange: vi.fn<VitestLooseMock>(),
    isPending: false,
    reconcile: vi.fn<VitestLooseMock>(),
    reconciliationRequired: {},
    removedIds: new Set<string>(),
    revokeWithConfirmation: vi.fn<VitestLooseMock>(),
    scopeAvailable: true,
    selectedStatus: 'active',
    ...overrides,
    resetKey: Symbol('integrity-penalties-pagination'),
  } satisfies MockIntegrityPenaltiesState
  return state
}

function renderClient() {
  return render(
    <IntegrityPenaltiesClient
      endpoint='/api/v1/report-integrity/penalties'
      flagsPath='/report-integrity/flags'
      initialData={initialData}
      initialStatus='active'
      penaltiesPath='/report-integrity/penalties'
      getById={vi.fn<VitestLooseMock>()}
      revoke={vi.fn<VitestLooseMock>()}
    />,
  )
}

describe('IntegrityPenaltiesClient', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('explains an unavailable report scope and renders the empty report table shape', () => {
    mockUseIntegrityPenalties.mockReturnValue(
      makeState({ scopeAvailable: false, penalties: [], hasNextPage: false }),
    )

    renderClient()

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Report penalties are unavailable until the API is upgraded.',
    )
    expect(screen.getByText('No penalties found')).toBeVisible()
    expect(screen.queryByRole('columnheader', { name: /multiplier/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Load next page' })).not.toBeInTheDocument()
  })

  it('clears a pagination error before retrying and keeps automatic pagination paused', () => {
    const state = makeState({ fetchError: new Error('network unavailable') })
    mockUseIntegrityPenalties.mockReturnValue(state)

    renderClient()
    expect(screen.getByRole('alert')).toHaveTextContent('Failed to load more')
    fireEvent.click(screen.getByRole('button', { name: /retry/i }))

    expect(state.clearError).toHaveBeenCalledOnce()
    expect(state.loadMore).toHaveBeenCalledOnce()
    expect(state.clearError.mock.invocationCallOrder[0]).toBeLessThan(
      state.loadMore.mock.invocationCallOrder[0]!,
    )
    expect(screen.queryByRole('button', { name: 'Load next page' })).not.toBeInTheDocument()
  })

  it('renders penalties and delegates pagination, filtering, and refresh', () => {
    const state = makeState()
    mockUseIntegrityPenalties.mockReturnValue(state)

    renderClient()
    fireEvent.click(screen.getByRole('button', { name: 'Load next page' }))
    fireEvent.change(screen.getByRole('combobox', { name: 'Penalty status' }), {
      target: { value: 'revoked' },
    })
    fireEvent.click(screen.getByRole('button', { name: /refresh/i }))

    expect(state.loadMore).toHaveBeenCalledOnce()
    expect(state.handleStatusChange).toHaveBeenCalledWith('revoked')
    expect(state.handleRefresh).toHaveBeenCalledOnce()
  })

  it('pauses pagination and disables refresh while a transition is pending', () => {
    mockUseIntegrityPenalties.mockReturnValue(makeState({ isPending: true }))

    renderClient()

    expect(screen.queryByRole('button', { name: 'Load next page' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /refresh/i })).toBeDisabled()
  })

  it('renders the penalties header before annual penalty reviews', () => {
    mockUseIntegrityPenalties.mockReturnValue(makeState())

    render(
      <IntegrityPenaltiesClient
        endpoint='/api/v1/report-integrity/penalties'
        flagsPath='/report-integrity/flags'
        initialData={initialData}
        initialStatus='active'
        penaltiesPath='/report-integrity/penalties'
        getById={vi.fn<VitestLooseMock>()}
        revoke={vi.fn<VitestLooseMock>()}
        annualReviews={{
          initialDuePage: {
            results: [],
            page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
          },
          getDue: vi.fn<VitestLooseMock>(),
          review: vi.fn<VitestLooseMock>(),
        }}
      />,
    )

    const header = screen.getByRole('banner')
    const annualReviews = screen.getByRole('region', { name: /annual penalty reviews/i })
    expect(header.compareDocumentPosition(annualReviews) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    )
  })
})

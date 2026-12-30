import { ApiError } from '@vouchington/api-client'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CommunityRestriction, CommunityRestrictionsResponseBody } from '@/types/api-responses'
import { makeCommunity } from '@/test-helpers/api-responses/communities'
import { loadJsonMessages } from '@/lib/i18n/load-json-messages'
import { mergeMessages } from '@/lib/i18n/use-translations'
import { LocaleProvider } from '@/lib/i18n/ui-locale-context'

const { mockActivate, mockLift, mockGetRestrictions, mockOnError, mockOnSuccess } = vi.hoisted(
  () => ({
    mockActivate: vi.fn<VitestLooseMock>(),
    mockLift: vi.fn<VitestLooseMock>(),
    mockGetRestrictions: vi.fn<VitestLooseMock>(),
    mockOnError: vi.fn<VitestLooseMock>(),
    mockOnSuccess: vi.fn<(message: string) => void>(),
  }),
)

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)
const mockNav = createNavMock()
const mockGetSlug = vi.hoisted(() =>
  vi.fn<(id: string) => Promise<string>>().mockResolvedValue('test-community'),
)
const mockRefresh = mockNav.refresh

vi.mock(import('@/lib/api/client/community-restrictions'), () => ({
  activateCommunityRestrictions: mockActivate,
  getRestrictionCommunitySlug: mockGetSlug,
  liftCommunityRestriction: mockLift,
  getCommunityRestrictionPage: mockGetRestrictions,
}))

vi.mock(import('@/lib/on-error'), () => ({
  default: mockOnError,
  onSuccess: mockOnSuccess,
}))

import { CommunityRaidModePanel } from '../community-raid-mode-panel'

describe('CommunityRaidModePanel', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('labels the restriction duration independently of bans in Spanish', async () => {
    mergeMessages('es', await loadJsonMessages('es'))
    render(
      <LocaleProvider locale='es'>
        <CommunityRaidModePanel
          community={makeCommunity()}
          initialData={makeData([])}
        />
      </LocaleProvider>,
    )
    expect(screen.getByRole('combobox', { name: 'Duración' })).toBeVisible()
  })

  it('renders empty state and activates default restrictions', async () => {
    mockActivate.mockResolvedValueOnce({ community_restrictions: {} })
    renderRestrictions([])

    expect(screen.getByText('No active restrictions.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Activate' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Activate' }))

    await waitFor(() => expect(mockActivate).toHaveBeenCalled())
    expect(mockActivate.mock.calls[0]?.[0]).toBe(makeCommunity().id)
    expect(mockActivate.mock.calls[0]?.[1]).toMatchObject({
      restrictionTypes: ['require_post_approval', 'no_new_member_posts'],
      reason: undefined,
    })
    expect(typeof mockActivate.mock.calls[0]?.[1].expiresAt).toBe('string')
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled())
  })

  it('shows past restrictions separately and continues their page without lift controls', async () => {
    const first = makeData([
      makeRestriction({ id: 'past-1', lifted_at: '2026-01-02T00:00:00.000Z' }),
    ])
    first.page_info = { has_next_page: true, start_cursor: null, end_cursor: 'past-cursor' }
    mockGetRestrictions.mockResolvedValueOnce(first)
    mockGetRestrictions.mockResolvedValueOnce(
      makeData([makeRestriction({ id: 'past-2', lifted_at: '2026-01-02T00:00:00.000Z' })]),
    )
    renderRestrictions([])
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Past' }))
    await screen.findByRole('button', { name: 'Load more' })
    expect(mockGetRestrictions).toHaveBeenLastCalledWith(makeCommunity().id, {
      status: 'past',
      after: undefined,
    })
    expect(screen.queryByRole('button', { name: 'Lift' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    await waitFor(() =>
      expect(mockGetRestrictions).toHaveBeenLastCalledWith(makeCommunity().id, {
        status: 'past',
        after: 'past-cursor',
      }),
    )
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument(),
    )
    expect(document.querySelectorAll('[data-pw="community-raid-mode-active-row"]')).toHaveLength(2)
  })

  it('moves between the tabs with the arrow keys and loads one only on Enter', async () => {
    const request = Promise.withResolvers<ReturnType<typeof makeData>>()
    mockGetRestrictions.mockReturnValueOnce(request.promise)
    renderRestrictions([])
    const active = screen.getByRole('tab', { name: 'Active' })
    const past = screen.getByRole('tab', { name: 'Past' })
    act(() => active.focus())
    fireEvent.keyDown(active, { key: 'ArrowRight' })
    await waitFor(() => expect(past).toHaveFocus())
    expect(mockGetRestrictions).not.toHaveBeenCalled()

    // Each tab names its own panel, shown or not.
    for (const tab of [active, past]) {
      expect(document.getElementById(tab.getAttribute('aria-controls')!)).toHaveRole('tabpanel')
    }

    fireEvent.keyDown(past, { key: 'Enter' })
    await waitFor(() =>
      expect(screen.getByRole('tabpanel', { name: 'Active' })).toHaveAttribute('aria-busy', 'true'),
    )
    request.resolve(makeData([]))
    await waitFor(() => expect(past).toHaveAttribute('aria-selected', 'true'))
    expect(past).toHaveFocus()
    expect(screen.getByRole('tabpanel', { name: 'Past' })).toHaveAttribute('aria-busy', 'false')
  })

  it('keeps the server-rendered active page when loading its first continuation', async () => {
    const initial = makeData([makeRestriction({ id: 'active-1' })])
    initial.page_info = { has_next_page: true, start_cursor: null, end_cursor: 'active-cursor' }
    const request = Promise.withResolvers<ReturnType<typeof makeData>>()
    mockGetRestrictions.mockReturnValueOnce(request.promise)
    render(
      <CommunityRaidModePanel
        community={makeCommunity()}
        initialData={initial}
      />,
    )
    expect(screen.queryByRole('button', { name: 'Lift all' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Load more' })).toBeDisabled())
    // The rows already shown stay valid, so the panel is not marked busy.
    expect(screen.getByRole('tabpanel', { name: 'Active' })).toHaveAttribute('aria-busy', 'false')
    request.resolve(makeData([makeRestriction({ id: 'active-2' })]))
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Lift' })).toHaveLength(2))
    expect(mockGetRestrictions).toHaveBeenLastCalledWith(makeCommunity().id, {
      status: 'active',
      after: 'active-cursor',
    })
  })

  it.each([
    { initial: [], name: 'empty' },
    { initial: [makeRestriction({ id: 'old' })], name: 'nonempty' },
  ])(
    'lifts the refreshed active list after switching tabs from a $name list',
    async ({ initial }) => {
      mockGetRestrictions.mockResolvedValueOnce(makeData([]))
      mockGetRestrictions.mockResolvedValueOnce(
        makeData([
          makeRestriction({ id: 'new' }),
          makeRestriction({ id: 'another', restriction_type: 'no_new_member_posts' }),
        ]),
      )
      render(
        <CommunityRaidModePanel
          community={makeCommunity()}
          initialData={makeData(initial)}
        />,
      )
      fireEvent.mouseDown(screen.getByRole('tab', { name: 'Past' }))
      await screen.findByRole('tabpanel', { name: 'Past' })
      expect(screen.queryByRole('button', { name: 'Lift all' })).not.toBeInTheDocument()
      fireEvent.mouseDown(screen.getByRole('tab', { name: 'Active' }))
      fireEvent.click(await screen.findByRole('button', { name: 'Lift all' }))
      await waitFor(() => expect(mockRefresh).toHaveBeenCalled())
      expect(mockLift.mock.calls).toEqual([
        [makeCommunity().id, 'new'],
        [makeCommunity().id, 'another'],
      ])
    },
  )

  it.each([undefined, new ApiError('No active restriction found', 404)])(
    'follows a rename after lifting an active or already lifted restriction (%s)',
    async error => {
      mockGetSlug.mockResolvedValueOnce('renamed')
      if (error) mockLift.mockRejectedValueOnce(error)
      else mockLift.mockResolvedValueOnce(undefined)
      renderRestrictions([makeRestriction()])

      fireEvent.click(screen.getByRole('button', { name: 'Lift' }))

      await waitFor(() =>
        expect(mockNav.replace).toHaveBeenCalledWith('/communities/renamed/settings/moderation', {
          scroll: false,
        }),
      )
      expect(mockGetSlug).toHaveBeenCalledWith(makeCommunity().id)
      expect(mockLift.mock.calls).toEqual([[makeCommunity().id, 'restriction-1']])
      expect(mockRefresh).not.toHaveBeenCalled()
      expect(mockOnError).not.toHaveBeenCalled()
      expect(mockOnSuccess).toHaveBeenCalledWith(
        error ? 'This restriction was already lifted or expired.' : 'Restriction lifted',
      )
    },
  )

  it('uses the ID route to recheck a missing community instead of refreshing the old slug', async () => {
    mockGetSlug.mockRejectedValueOnce(new ApiError('Community not found', 404))
    const community = renderRestrictions([makeRestriction()])
    fireEvent.click(screen.getByRole('button', { name: 'Lift all' }))
    const path = `/communities/${community.id}/settings/moderation`
    await waitFor(() => expect(mockNav.replace).toHaveBeenCalledWith(path, { scroll: false }))
    expect(mockRefresh).not.toHaveBeenCalled()
  })

  it('refreshes after partial lift-all failures', async () => {
    mockLift.mockResolvedValueOnce(undefined)
    mockLift.mockRejectedValueOnce(new Error('failed'))
    render(
      <CommunityRaidModePanel
        community={makeCommunity()}
        initialData={makeData([
          makeRestriction({ id: 'restriction-1', restriction_type: 'no_links' }),
          makeRestriction({ id: 'restriction-2', restriction_type: 'no_new_member_posts' }),
        ])}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Lift all' }))

    await waitFor(() => expect(mockLift).toHaveBeenCalledTimes(2))
    expect(mockOnError).toHaveBeenCalled()
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled())
  })
})

function renderRestrictions(restrictions: CommunityRestriction[]) {
  const community = makeCommunity()
  render(
    <CommunityRaidModePanel
      community={community}
      initialData={makeData(restrictions)}
    />,
  )
  return community
}

function makeRestriction(overrides: Partial<CommunityRestriction> = {}): CommunityRestriction {
  return {
    __entity_type: 'community_restriction',
    id: 'restriction-1',
    community_id: 'community-1',
    restriction_type: 'no_links',
    activated_by_id: 'owner-1',
    activated_at: '2026-01-01T00:00:00.000Z',
    expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    lifted_at: null,
    lifted_by_id: null,
    reason: 'brigade',
    ...overrides,
  }
}

function makeData(restrictions: CommunityRestriction[]): CommunityRestrictionsResponseBody {
  return {
    results: restrictions.map(restriction => ({
      __entity_type: 'community_restriction' as const,
      id: restriction.id,
    })),
    page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
    community_restrictions: Object.fromEntries(
      restrictions.map(restriction => [restriction.id, restriction]),
    ),
  }
}

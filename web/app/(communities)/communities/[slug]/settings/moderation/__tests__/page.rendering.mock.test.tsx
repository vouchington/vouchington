import '@/test-helpers/i18n/mock-json-messages'
import { describe, expect, it, beforeEach, vi } from 'vitest'
import { configure, render, screen } from '@testing-library/react'
import {
  mockGetCurrentUser,
  mockIsAdmin,
  mockIsModerationStaff,
  mockCommunityAutomodFlagsPanel,
  mockCommunityAutomodReviewPanel,
  mockGetCommunity,
  mockGetCommunityClassifierSlot,
  mockGetCommunityAutomodRecentActions,
  mockGetCommunityModerationQueue,
  mockGetCommunityPendingModerationReports,
  makeUser,
  makeCommunityData,
  resetModerationPageMocks,
} from '@/test-helpers/components/community-moderation-page-fixtures'
import {
  defaultAutomodActions,
  defaultAutomodFlags,
} from '@/test-helpers/components/community-moderation-page-defaults'
import {
  mockGetModmailInboxServer,
  resetCommunityModerationModmailMocks,
} from '@/test-helpers/components/community-moderation-modmail-test-helper'

import CommunityModerationPage from '../page'

const { mockCaptureException } = vi.hoisted(() => ({
  mockCaptureException: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('@sentry/nextjs'),
  () => ({ captureException: mockCaptureException }) as unknown as typeof import('@sentry/nextjs'),
)

configure({ testIdAttribute: 'data-pw' })

describe('CommunityModerationPage rendering', () => {
  beforeEach(() => {
    resetModerationPageMocks()
    resetCommunityModerationModmailMocks()
  })

  it('renders the moderation page for a moderator and calls isModerationStaff', async () => {
    mockGetCurrentUser.mockResolvedValue(makeUser())
    mockGetCommunity.mockResolvedValueOnce(makeCommunityData('moderator'))
    mockIsAdmin.mockReturnValue(false)
    mockIsModerationStaff.mockReturnValue(false)

    const jsx = await CommunityModerationPage({
      params: Promise.resolve({ slug: 'test-community' }),
    })
    render(jsx)

    expect(mockGetCommunityClassifierSlot).toHaveBeenCalledWith('test-community')
    expect(screen.queryByRole('heading', { name: 'Classifier slot' })).toBeNull()
    expect(mockIsModerationStaff).toHaveBeenCalled()
    expect(mockGetCommunityAutomodRecentActions).toHaveBeenCalledWith('test-community', {
      searchParams: { window: '48h', limit: 10 },
    })
    expect(mockCommunityAutomodReviewPanel).toHaveBeenCalledWith(
      expect.objectContaining({
        actions: defaultAutomodActions.automod_actions,
        communitySlug: 'test-community',
        stats: defaultAutomodActions.stats,
      }),
      undefined,
    )
    expect(mockGetModmailInboxServer).toHaveBeenCalledWith('test-community')
    expect(screen.getByTestId('modmail-inbox')).toHaveTextContent('modmail-inbox:1')
  })

  it.each([true, false, undefined])(
    'shows the classifier slot and gates personal evals with flag %s',
    async enabled => {
      mockGetCurrentUser.mockResolvedValue(makeUser())
      mockGetCommunity.mockResolvedValueOnce(makeCommunityData('moderator'))
      mockGetCommunityClassifierSlot.mockResolvedValueOnce({
        ...(enabled === undefined ? {} : { personal_evals_enabled: enabled }),
        classifier_slot: {
          active: false,
          owned: false,
          limit: 2,
          used: 1,
          can_claim: true,
          can_release: false,
          can_move: true,
          blocked_reason: null,
          move_sources: [{ slug: 'music', name: 'Music' }],
        },
      })
      render(await CommunityModerationPage({ params: Promise.resolve({ slug: 'test-community' }) }))
      expect(screen.getByRole('heading', { name: 'Classifier slot' })).toBeVisible()
      const personal = screen.queryByRole('button', { name: 'Personal eval keys' })
      expect(personal !== null).toBe(enabled === true)
      expect(screen.getByText('Your slots in use: 1 of 2')).toBeVisible()
      expect(screen.getByRole('button', { name: 'Use a slot' })).toBeEnabled()
      expect(screen.getByRole('button', { name: 'Move slot here from music' })).toBeEnabled()
    },
  )

  it('keeps the other moderation tools available if the classifier slot cannot load', async () => {
    mockGetCurrentUser.mockResolvedValue(makeUser())
    mockGetCommunity.mockResolvedValueOnce(makeCommunityData('moderator'))
    const error = new Error('Slot unavailable')
    mockGetCommunityClassifierSlot.mockRejectedValueOnce(error)
    render(await CommunityModerationPage({ params: Promise.resolve({ slug: 'test-community' }) }))
    expect(screen.getByText(/Classifier slot/)).toBeVisible()
    expect(screen.getByText('automod-action-form')).toBeVisible()
    expect(mockCaptureException).toHaveBeenCalledWith(error, { tags: { panel: 'classifierSlot' } })
  })

  it('puts the report queue first and links to every other section', async () => {
    mockGetCurrentUser.mockResolvedValue(makeUser())
    mockGetCommunity.mockResolvedValueOnce(makeCommunityData('moderator'))
    mockIsAdmin.mockReturnValue(false)
    mockIsModerationStaff.mockReturnValue(false)

    const jsx = await CommunityModerationPage({
      params: Promise.resolve({ slug: 'test-community' }),
    })
    render(jsx)

    const queue = screen.getByTestId('mod-queue')
    const modmail = screen.getByTestId('modmail-inbox')
    expect(queue.compareDocumentPosition(modmail) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const nav = screen.getByRole('navigation', { name: 'Sections' })
    const hrefs = Array.from(nav.querySelectorAll('a')).map(link => link.getAttribute('href'))
    expect(hrefs).toEqual([
      '#moderation-queue',
      '#ai-agents',
      '#automod',
      '#community-settings',
      '#bans',
      '#modmail',
    ])
    for (const href of hrefs) expect(document.getElementById(href!.slice(1))).not.toBeNull()
  })

  it('loads the open automod flags and renders them in their own panel', async () => {
    mockGetCurrentUser.mockResolvedValue(makeUser())
    mockGetCommunity.mockResolvedValueOnce(makeCommunityData('moderator'))
    mockIsAdmin.mockReturnValue(false)
    mockIsModerationStaff.mockReturnValue(false)
    const entries = [{ id: 'post-1', entity_id: 'post-1', queue_source: 'automod_flag' }]
    mockGetCommunityModerationQueue.mockResolvedValueOnce({ ...defaultAutomodFlags, entries })

    const jsx = await CommunityModerationPage({
      params: Promise.resolve({ slug: 'test-community' }),
    })
    render(jsx)

    expect(mockGetCommunityModerationQueue).toHaveBeenCalledWith('test-community', {
      searchParams: { source: 'automod_flag', limit: 25 },
    })
    expect(mockCommunityAutomodFlagsPanel).toHaveBeenCalledWith(
      expect.objectContaining({ entries, communitySlug: 'test-community' }),
      undefined,
    )
  })

  it('reports a failed flag lookup to Sentry without failing the page', async () => {
    mockGetCurrentUser.mockResolvedValue(makeUser())
    mockGetCommunity.mockResolvedValueOnce(makeCommunityData('moderator'))
    mockIsAdmin.mockReturnValue(false)
    mockIsModerationStaff.mockReturnValue(false)
    const failure = new Error('network failure')
    mockGetCommunityModerationQueue.mockRejectedValueOnce(failure)

    await expect(
      CommunityModerationPage({ params: Promise.resolve({ slug: 'test-community' }) }),
    ).resolves.toBeDefined()

    expect(mockCaptureException).toHaveBeenCalledWith(failure, {
      tags: { panel: 'automodFlags' },
    })
  })

  it('passes an explicit failure state when the server-rendered inbox request fails', async () => {
    mockGetCurrentUser.mockResolvedValue(makeUser())
    mockGetCommunity.mockResolvedValueOnce(makeCommunityData('moderator'))
    mockIsAdmin.mockReturnValue(false)
    mockIsModerationStaff.mockReturnValue(false)
    mockGetModmailInboxServer.mockRejectedValueOnce(new Error('network failure'))

    const jsx = await CommunityModerationPage({
      params: Promise.resolve({ slug: 'test-community' }),
    })
    render(jsx)

    expect(screen.getByTestId('modmail-inbox')).toHaveTextContent('modmail-inbox:error')
  })

  it.each([
    ['site admin', null, true, true],
    ['community owner', 'owner', false, false],
  ])('renders the moderation page for a %s', async (_label, role, admin, staff) => {
    mockGetCurrentUser.mockResolvedValue(makeUser())
    mockGetCommunity.mockResolvedValueOnce(makeCommunityData(role))
    mockIsAdmin.mockReturnValue(admin)
    mockIsModerationStaff.mockReturnValue(staff)

    const jsx = await CommunityModerationPage({
      params: Promise.resolve({ slug: 'test-community' }),
    })
    render(jsx)

    expect(screen.getByText('mod-queue')).toBeInTheDocument()
    expect(screen.getByText('automod-action-form')).toBeInTheDocument()
  })

  it('passes a valid report sort to the moderation queue fetch and component', async () => {
    mockGetCurrentUser.mockResolvedValue(makeUser())
    mockGetCommunity.mockResolvedValueOnce(makeCommunityData('owner'))
    mockIsAdmin.mockReturnValue(false)
    mockIsModerationStaff.mockReturnValue(false)

    const jsx = await CommunityModerationPage({
      params: Promise.resolve({ slug: 'test-community' }),
      searchParams: Promise.resolve({ reportSort: 'most_reported' }),
    })
    render(jsx)

    expect(mockGetCommunityPendingModerationReports).toHaveBeenCalledWith('test-community', {
      searchParams: { sort: 'most_reported' },
    })
    expect(screen.getByTestId('mod-queue')).toHaveTextContent('sort:most_reported')
  })

  it('falls back to newest-first for non-staff invalid report sort values', async () => {
    mockGetCurrentUser.mockResolvedValue(makeUser())
    mockGetCommunity.mockResolvedValueOnce(makeCommunityData('owner'))
    mockIsAdmin.mockReturnValue(false)
    mockIsModerationStaff.mockReturnValue(false)

    const jsx = await CommunityModerationPage({
      params: Promise.resolve({ slug: 'test-community' }),
      searchParams: Promise.resolve({ reportSort: 'newest' }),
    })
    render(jsx)

    expect(mockGetCommunityPendingModerationReports).toHaveBeenCalledWith('test-community', {
      searchParams: { sort: 'created_at_desc' },
    })
    expect(screen.getByTestId('mod-queue')).toHaveTextContent('sort:created_at_desc')
  })

  it('marks a valid URL-selected moderation tab as explicit', async () => {
    mockGetCurrentUser.mockResolvedValue(makeUser())
    mockGetCommunity.mockResolvedValueOnce(makeCommunityData('owner'))
    mockIsAdmin.mockReturnValue(false)
    mockIsModerationStaff.mockReturnValue(false)

    const jsx = await CommunityModerationPage({
      params: Promise.resolve({ slug: 'test-community' }),
      searchParams: Promise.resolve({ tab: 'posts' }),
    })
    render(jsx)

    expect(screen.getByTestId('mod-queue')).toHaveTextContent('tab:posts')
    expect(screen.getByTestId('mod-queue')).toHaveTextContent('explicit:true')
  })
})

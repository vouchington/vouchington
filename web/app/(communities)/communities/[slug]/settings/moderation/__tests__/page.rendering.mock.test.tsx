import '@/test-helpers/i18n/mock-json-messages'
import { describe, expect, it, beforeEach, vi } from 'vitest'
import { configure, render, screen } from '@testing-library/react'
import {
  mockGetCurrentUser,
  mockIsAdmin,
  mockIsModerationStaff,
  mockCommunityAutomodReviewPanel,
  mockGetCommunity,
  mockGetCommunityClassifierSlot,
  mockGetCommunityAiAgents,
  mockGetCommunityAgentPrompts,
  mockGetCommunityAgentPromptHistory,
  mockGetCommunityAutomodRecentActions,
  mockGetCommunityBans,
  mockGetCommunityRestrictions,
  mockGetMyModeratorVacation,
  mockGetCommunityPendingModerationReports,
  makeUser,
  makeCommunityData,
  resetModerationPageMocks,
} from '@/test-helpers/components/community-moderation-page-fixtures'
import { defaultAutomodActions } from '@/test-helpers/components/community-moderation-page-defaults'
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
    expect(mockCaptureException).toHaveBeenCalledWith(error, { tags: { panel: 'classifierSlot' } })
  })

  it('puts the report queue first and links to every other section', async () => {
    mockGetCurrentUser.mockResolvedValue(makeUser())
    mockGetCommunity.mockResolvedValueOnce(makeCommunityData('moderator'))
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

  it('passes an explicit failure state when the server-rendered inbox request fails', async () => {
    mockGetCurrentUser.mockResolvedValue(makeUser())
    mockGetCommunity.mockResolvedValueOnce(makeCommunityData('moderator'))
    mockIsModerationStaff.mockReturnValue(false)
    mockGetModmailInboxServer.mockRejectedValueOnce(new Error('network failure'))

    const jsx = await CommunityModerationPage({
      params: Promise.resolve({ slug: 'test-community' }),
    })
    render(jsx)

    expect(screen.getByTestId('modmail-inbox')).toHaveTextContent('modmail-inbox:error')
  })

  it('renders settings panels for a site admin without community membership', async () => {
    mockGetCurrentUser.mockResolvedValue(makeUser())
    mockGetCommunity.mockResolvedValueOnce(makeCommunityData(null))
    mockIsAdmin.mockReturnValue(true)
    mockIsModerationStaff.mockReturnValue(true)

    const jsx = await CommunityModerationPage({
      params: Promise.resolve({ slug: 'test-community' }),
    })
    render(jsx)

    expect(screen.getByText('mod-queue')).toBeInTheDocument()
    expect(screen.getByTestId('mod-queue')).toHaveTextContent('removeComments:true')
    expect(screen.getByText('post-type-settings')).toBeInTheDocument()
    expect(screen.getByText('ai-agents-panel')).toBeInTheDocument()
    expect(screen.getByText('bans-panel')).toBeInTheDocument()
    expect(screen.getByText('raid-mode-panel')).toBeInTheDocument()
    expect(mockGetMyModeratorVacation).not.toHaveBeenCalled()
  })

  it('skips community settings fetches and hides settings panels for a site moderator without membership', async () => {
    mockGetCurrentUser.mockResolvedValue(makeUser())
    mockGetCommunity.mockResolvedValueOnce(makeCommunityData(null))
    mockIsAdmin.mockReturnValue(false)
    mockIsModerationStaff.mockReturnValue(true)

    const jsx = await CommunityModerationPage({
      params: Promise.resolve({ slug: 'test-community' }),
    })
    render(jsx)

    expect(screen.getByText('mod-queue')).toBeInTheDocument()
    expect(screen.getByTestId('mod-queue')).toHaveTextContent('removeComments:false')
    expect(screen.getByTestId('modmail-inbox')).toHaveTextContent('modmail-inbox:1')
    expect(screen.getByText('moderator-stats-panel')).toBeInTheDocument()
    expect(mockGetCommunityClassifierSlot).not.toHaveBeenCalled()
    expect(mockGetCommunityAiAgents).not.toHaveBeenCalled()
    expect(mockGetCommunityAutomodRecentActions).not.toHaveBeenCalled()
    expect(mockGetCommunityAgentPrompts).not.toHaveBeenCalled()
    expect(mockGetCommunityAgentPromptHistory).not.toHaveBeenCalled()
    expect(mockGetCommunityBans).not.toHaveBeenCalled()
    expect(mockGetCommunityRestrictions).not.toHaveBeenCalled()
    expect(mockGetMyModeratorVacation).not.toHaveBeenCalled()
    expect(mockCaptureException).not.toHaveBeenCalled()
    expect(screen.queryByText('post-type-settings')).toBeNull()
    expect(screen.queryByText('ai-agents-panel')).toBeNull()
    expect(screen.queryByText('bans-panel')).toBeNull()
    expect(screen.queryByText('raid-mode-panel')).toBeNull()
    expect(screen.queryByText('onboarding-checklist')).toBeNull()
    const nav = screen.getByRole('navigation', { name: 'Sections' })
    const hrefs = Array.from(nav.querySelectorAll('a')).map(link => link.getAttribute('href'))
    expect(hrefs).toEqual(['#moderation-queue', '#modmail'])
    for (const href of hrefs) expect(document.getElementById(href!.slice(1))).not.toBeNull()
  })

  it('renders the moderation page for a community owner', async () => {
    mockGetCurrentUser.mockResolvedValue(makeUser())
    mockGetCommunity.mockResolvedValueOnce(makeCommunityData('owner'))
    mockIsAdmin.mockReturnValue(false)
    mockIsModerationStaff.mockReturnValue(false)

    const jsx = await CommunityModerationPage({
      params: Promise.resolve({ slug: 'test-community' }),
    })
    render(jsx)

    expect(screen.getByText('mod-queue')).toBeInTheDocument()
    expect(mockGetMyModeratorVacation).toHaveBeenCalledWith('test-community')
  })

  it('passes a valid report sort to the moderation queue fetch and component', async () => {
    mockGetCurrentUser.mockResolvedValue(makeUser())
    mockGetCommunity.mockResolvedValueOnce(makeCommunityData('owner'))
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

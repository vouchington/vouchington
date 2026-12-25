import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import type { CommunityModerationReport } from '@/types/api-responses'

const mockNav = createNavMock()
const mockFetch = vi.fn<typeof fetch>()

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)
import { ModQueue } from '../mod-queue'

const POST_PATH = '/api/v1/communities/credit-cards/posts/post-2'
const REPORT_PATH = '/api/v1/communities/credit-cards/reports/report-post'
const UNPUBLISH = { status: 'unpublished', reason_code: 'staff_unpublished' }
const COMMENT_NOTICE = 'Selected comments will not keep this note.'
const AUTHOR_SEES_REASON = 'The author will see this reason on the rejected post.'
const WAITING_AUTHORS_SEE_REASON = 'Authors of the waiting posts will see this reason.'
const NOT_SAVED_NOTICE =
  'This reason will not be saved for the selected published posts and comments.'

describe('ModQueue bulk removal staff notes', () => {
  beforeEach(() => {
    mockNav.reset()
    // Only the transport is replaced, so these cover the request the toolbar really sends. Reads
    // made on render never settle.
    mockFetch
      .mockReset()
      .mockImplementation((_url, init) =>
        init?.method === 'PATCH'
          ? Promise.resolve(new Response(null, { status: 204 }))
          : new Promise(() => {}),
      )
    vi.stubGlobal('fetch', mockFetch)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each([
    {
      viewer: 'staff',
      isStaff: true,
      typed: '  Repeat spam account  ',
      body: { ...UNPUBLISH, private_note: 'Repeat spam account' },
    },
    { viewer: 'staff with a blank note', isStaff: true, typed: '   ', body: UNPUBLISH },
    { viewer: 'a community moderator', isStaff: false, typed: 'Off topic', body: UNPUBLISH },
  ])(
    'sends only a private note when $viewer bulk removes a published post',
    async ({ isStaff, typed, body }) => {
      renderReports(isStaff)

      select('published post')
      openBulkRemoval()
      fireEvent.change(within(getBulkToolbar()).getByRole('textbox'), { target: { value: typed } })
      fireEvent.click(within(getBulkToolbar()).getByRole('button', { name: 'Confirm' }))

      await waitFor(() => expect(sentPatches()).toHaveLength(2))
      expect(sentPatches()).toEqual([
        [POST_PATH, body],
        [REPORT_PATH, { status: 'reviewed' }],
      ])
    },
  )

  it('tells staff that selected comments will not keep the note', () => {
    renderReports(true)

    select('published post')
    openBulkRemoval()
    expect(screen.queryByText(COMMENT_NOTICE)).not.toBeInTheDocument()

    select('reported comment')
    expect(screen.getByText(COMMENT_NOTICE)).toBeInTheDocument()
    expect(within(getBulkToolbar()).getByRole('textbox')).toHaveAccessibleDescription(
      `Use 4000 characters or fewer. ${COMMENT_NOTICE}`,
    )
  })

  it.each(['published post', 'reported comment'])(
    'tells a community moderator that the reason is not saved for a %s',
    label => {
      renderReports(false)

      select('pending post')
      openBulkRemoval()
      const reason = within(getBulkToolbar()).getByRole('textbox')
      expect(screen.queryByText(NOT_SAVED_NOTICE)).not.toBeInTheDocument()
      expect(reason).toHaveAccessibleDescription(
        `Use 1000 characters or fewer. ${AUTHOR_SEES_REASON}`,
      )

      select(label)
      expect(reason).toHaveAccessibleDescription(
        `Use 1000 characters or fewer. ${WAITING_AUTHORS_SEE_REASON} ${NOT_SAVED_NOTICE}`,
      )
    },
  )

  it('omits the author-visibility hint for an automod-held post report alone or with published content', () => {
    renderReports(false)

    select('held post')
    openBulkRemoval()
    const reason = within(getBulkToolbar()).getByRole('textbox')
    expect(screen.queryByText(AUTHOR_SEES_REASON)).not.toBeInTheDocument()
    expect(screen.queryByText(WAITING_AUTHORS_SEE_REASON)).not.toBeInTheDocument()
    expect(screen.queryByText(NOT_SAVED_NOTICE)).not.toBeInTheDocument()
    expect(reason).toHaveAccessibleDescription('Use 1000 characters or fewer.')

    select('published post')
    expect(screen.queryByText(AUTHOR_SEES_REASON)).not.toBeInTheDocument()
    expect(screen.queryByText(WAITING_AUTHORS_SEE_REASON)).not.toBeInTheDocument()
    expect(reason).toHaveAccessibleDescription(`Use 1000 characters or fewer. ${NOT_SAVED_NOTICE}`)
  })

  it('scopes the author-visibility hint when a waiting post report is combined with held and published reports', () => {
    renderReports(false)

    select('pending post')
    select('held post')
    openBulkRemoval()
    const reason = within(getBulkToolbar()).getByRole('textbox')
    expect(screen.queryByText(AUTHOR_SEES_REASON)).not.toBeInTheDocument()
    expect(screen.queryByText(NOT_SAVED_NOTICE)).not.toBeInTheDocument()
    expect(reason).toHaveAccessibleDescription(
      `Use 1000 characters or fewer. ${WAITING_AUTHORS_SEE_REASON}`,
    )

    select('published post')
    expect(reason).toHaveAccessibleDescription(
      `Use 1000 characters or fewer. ${WAITING_AUTHORS_SEE_REASON} ${NOT_SAVED_NOTICE}`,
    )
  })

  it('tells staff nothing about an unsaved reason', () => {
    renderReports(true)

    select('published post')
    openBulkRemoval()

    expect(screen.queryByText(NOT_SAVED_NOTICE)).not.toBeInTheDocument()
  })

  it('shows community moderators no notice about a private note', () => {
    renderReports(false)

    select('reported comment')
    openBulkRemoval()

    expect(screen.queryByText(COMMENT_NOTICE)).not.toBeInTheDocument()
  })
})

function select(label: string) {
  fireEvent.click(
    screen.getByRole('checkbox', { name: new RegExp(`select report for ${label}`, 'i') }),
  )
}

function openBulkRemoval() {
  fireEvent.click(within(getBulkToolbar()).getByRole('button', { name: 'Remove' }))
}

function getBulkToolbar(): HTMLElement {
  return screen.getByText(/\d+ item(?:s)? selected/).parentElement!.parentElement!
}

function sentPatches() {
  return mockFetch.mock.calls.flatMap(([url, init]) =>
    init?.method === 'PATCH'
      ? [[new URL(url as string, window.location.origin).pathname, JSON.parse(init.body as string)]]
      : [],
  )
}

function renderReports(isStaff: boolean) {
  render(
    <ModQueue
      data={{
        results: [],
        page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
        posts: {},
        posts_metrics: {},
      }}
      reportsData={{
        reports: [
          makeReport('report-post', 'post', 'post-2', 'Published post'),
          makeReport('report-comment', 'comment', 'comment-1', 'Reported comment'),
          {
            ...makeReport('report-pending', 'post', 'post-3', 'Pending post'),
            target_pending_community_review: true,
          },
          {
            ...makeReport('report-held', 'post', 'post-4', 'Held post'),
            target_pending_community_review: true,
            target_automod_held: true,
          },
        ],
      }}
      communitySlug='credit-cards'
      isStaff={isStaff}
    />,
  )
}

function makeReport(
  id: string,
  entity_type: CommunityModerationReport['entity_type'],
  entity_id: string,
  target_label: string,
): CommunityModerationReport {
  return {
    id,
    entity_type,
    entity_id,
    target_label,
    created_at: '2026-05-31T00:00:00.000Z',
    reviewed_at: null,
    admin_action_path: '/discussion/reported-post',
    target_path: '/discussion/reported-post',
    target_pending_community_review: false,
    target_content: null,
    reason: 'spam',
    note: null,
    status: 'pending',
    report_count: 1,
    resolved_by_id: null,
  }
}

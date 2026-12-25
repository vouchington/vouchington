import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import type { CommunityPostsResponseBody } from '@/types/api-responses'

const mockNav = createNavMock()
const mockFetch = vi.fn<typeof fetch>()

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)
import { ModQueue } from '../mod-queue'

const POST_PATH = '/api/v1/communities/credit-cards/posts/post-1'
const PRIVATE_NOTE_LABEL = 'Private note (the author does not see it)'
const AUTHOR_SEES_REASON = 'The author will see this reason on the rejected post.'
const WAITING_AUTHORS_SEE_REASON = 'Authors of the waiting posts will see this reason.'
const VERSION = 'a'.repeat(64)
const AUTOMOD_HOLD = { rule_id: 'rule-1', rule_text: 'Spam links' }

describe('ModQueue rejection requests', () => {
  beforeEach(() => {
    mockNav.reset()
    // Only the transport is replaced, so these cover the request each control really sends. Reads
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
      field: PRIVATE_NOTE_LABEL,
      maxLength: '4000',
      typed: '  Repeat spam account  ',
      body: { reason_code: 'staff_rejected', private_note: 'Repeat spam account' },
    },
    {
      viewer: 'staff with a blank note',
      isStaff: true,
      field: PRIVATE_NOTE_LABEL,
      maxLength: '4000',
      typed: '   ',
      body: { reason_code: 'staff_rejected' },
    },
    {
      viewer: 'a community moderator',
      isStaff: false,
      field: 'Rejection reason',
      maxLength: '1000',
      typed: 'Off topic',
      body: { reason: 'Off topic', review_version: VERSION },
    },
  ])(
    'sends the typed text when $viewer rejects one post',
    async ({ isStaff, field, maxLength, typed, body }) => {
      renderPostsTab(isStaff)

      fireEvent.click(screen.getByRole('button', { name: 'Reject' }))
      const input = screen.getByRole('textbox', { name: field })
      expect(input).toHaveAttribute('maxlength', maxLength)
      expect(input).toHaveAccessibleDescription(
        isStaff
          ? `Use ${maxLength} characters or fewer.`
          : `Use ${maxLength} characters or fewer. ${AUTHOR_SEES_REASON}`,
      )
      fireEvent.change(input, { target: { value: typed } })
      fireEvent.click(screen.getByRole('button', { name: 'Confirm Reject' }))

      await waitFor(() => expect(sentPatches()).not.toHaveLength(0))
      expect(sentPatches()).toEqual([[POST_PATH, { status: 'rejected', ...body }]])
    },
  )

  it.each([
    {
      viewer: 'staff',
      isStaff: true,
      field: PRIVATE_NOTE_LABEL,
      maxLength: '4000',
      typed: `  ${'n'.repeat(4000)} extra  `,
      body: { reason_code: 'staff_rejected', private_note: 'n'.repeat(4000) },
    },
    {
      viewer: 'staff with no note',
      isStaff: true,
      field: PRIVATE_NOTE_LABEL,
      maxLength: '4000',
      typed: '',
      body: { reason_code: 'staff_rejected' },
    },
    {
      viewer: 'a community moderator',
      isStaff: false,
      field: 'Bulk removal reason',
      maxLength: '1000',
      typed: '  Off topic  ',
      body: { reason: 'Off topic', review_version: VERSION },
    },
  ])(
    'sends the shared text when $viewer bulk rejects posts',
    async ({ isStaff, field, maxLength, typed, body }) => {
      renderPostsTab(isStaff)

      fireEvent.click(screen.getByRole('checkbox', { name: /select pending post pending post/i }))
      fireEvent.click(within(getBulkToolbar()).getByRole('button', { name: 'Remove' }))
      const input = screen.getByRole('textbox', { name: field })
      expect(input).toHaveAttribute('maxlength', maxLength)
      expect(input).toHaveAccessibleDescription(
        isStaff
          ? `Use ${maxLength} characters or fewer.`
          : `Use ${maxLength} characters or fewer. ${AUTHOR_SEES_REASON}`,
      )
      fireEvent.change(input, { target: { value: typed } })
      fireEvent.click(within(getBulkToolbar()).getByRole('button', { name: 'Confirm' }))

      await waitFor(() => expect(sentPatches()).not.toHaveLength(0))
      expect(sentPatches()).toEqual([[POST_PATH, { status: 'rejected', ...body }]])
    },
  )

  it('omits the author-visibility hint for an automod-held post on single reject', () => {
    renderPostsTab(false, [makePost('post-held', 'Held post', { automod_hold: AUTOMOD_HOLD })])

    fireEvent.click(screen.getByRole('button', { name: 'Reject' }))
    const input = screen.getByRole('textbox', { name: 'Rejection reason' })
    expect(screen.queryByText(AUTHOR_SEES_REASON)).not.toBeInTheDocument()
    expect(input).toHaveAccessibleDescription('Use 1000 characters or fewer.')
  })

  it('omits the author-visibility hint when bulk removing only an automod-held post', () => {
    renderPostsTab(false, [makePost('post-held', 'Held post', { automod_hold: AUTOMOD_HOLD })])

    fireEvent.click(screen.getByRole('checkbox', { name: /select pending post held post/i }))
    fireEvent.click(within(getBulkToolbar()).getByRole('button', { name: 'Remove' }))
    const input = screen.getByRole('textbox', { name: 'Bulk removal reason' })
    expect(screen.queryByText(AUTHOR_SEES_REASON)).not.toBeInTheDocument()
    expect(screen.queryByText(WAITING_AUTHORS_SEE_REASON)).not.toBeInTheDocument()
    expect(input).toHaveAccessibleDescription('Use 1000 characters or fewer.')
  })

  it('omits the author-visibility hint for a platform-rejected post on single reject', () => {
    renderPostsTab(false, [
      makePost('post-blocked', 'Blocked post', { clearance_status: 'rejected' }),
    ])

    fireEvent.click(screen.getByRole('button', { name: 'Reject' }))
    const input = screen.getByRole('textbox', { name: 'Rejection reason' })
    expect(screen.queryByText(AUTHOR_SEES_REASON)).not.toBeInTheDocument()
    expect(input).toHaveAccessibleDescription('Use 1000 characters or fewer.')
  })

  it('scopes the author-visibility hint away from a platform-rejected post in a bulk removal', () => {
    renderPostsTab(false, [
      makePost('post-1', 'Pending post'),
      makePost('post-blocked', 'Blocked post', { clearance_status: 'rejected' }),
    ])

    fireEvent.click(screen.getByRole('checkbox', { name: /select pending post pending post/i }))
    fireEvent.click(screen.getByRole('checkbox', { name: /select pending post blocked post/i }))
    fireEvent.click(within(getBulkToolbar()).getByRole('button', { name: 'Remove' }))
    const input = screen.getByRole('textbox', { name: 'Bulk removal reason' })
    expect(input).toHaveAccessibleDescription(
      `Use 1000 characters or fewer. ${WAITING_AUTHORS_SEE_REASON}`,
    )
  })

  it('scopes the author-visibility hint to waiting posts when waiting and held posts are selected together', () => {
    renderPostsTab(false, [
      makePost('post-1', 'Pending post'),
      makePost('post-held', 'Held post', { automod_hold: AUTOMOD_HOLD }),
    ])

    fireEvent.click(screen.getByRole('checkbox', { name: /select pending post pending post/i }))
    fireEvent.click(screen.getByRole('checkbox', { name: /select pending post held post/i }))
    fireEvent.click(within(getBulkToolbar()).getByRole('button', { name: 'Remove' }))
    const input = screen.getByRole('textbox', { name: 'Bulk removal reason' })
    expect(screen.queryByText(AUTHOR_SEES_REASON)).not.toBeInTheDocument()
    expect(input).toHaveAccessibleDescription(
      `Use 1000 characters or fewer. ${WAITING_AUTHORS_SEE_REASON}`,
    )
  })
})

function makePost(
  id: string,
  title: string,
  overrides: Partial<CommunityPostsResponseBody['posts'][string]> = {},
): CommunityPostsResponseBody['posts'][string] {
  return {
    id,
    title,
    markdown: 'Please review this.',
    created_at: '2026-05-31T00:00:00.000Z',
    review_version: VERSION,
    ...overrides,
  } as CommunityPostsResponseBody['posts'][string]
}

function sentPatches() {
  return mockFetch.mock.calls.flatMap(([url, init]) =>
    init?.method === 'PATCH'
      ? [[new URL(url as string, window.location.origin).pathname, JSON.parse(init.body as string)]]
      : [],
  )
}

function renderPostsTab(
  isStaff: boolean,
  posts: CommunityPostsResponseBody['posts'][string][] = [makePost('post-1', 'Pending post')],
) {
  const data: CommunityPostsResponseBody = {
    results: posts.map(post => ({ __entity_type: 'post', id: post.id })),
    page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
    posts: Object.fromEntries(posts.map(post => [post.id, post])),
    posts_metrics: {},
  }

  render(
    <ModQueue
      data={data}
      reportsData={{ reports: [] }}
      communitySlug='credit-cards'
      isStaff={isStaff}
    />,
  )
  fireEvent.mouseDown(screen.getByRole('tab', { name: /posts/i }))
}

function getBulkToolbar(): HTMLElement {
  return screen.getByText(/\d+ item(?:s)? selected/).parentElement!.parentElement!
}

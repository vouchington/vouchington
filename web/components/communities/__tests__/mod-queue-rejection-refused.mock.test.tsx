import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import type { CommunityModerationReport, CommunityPostsResponseBody } from '@/types/api-responses'

const mockNav = createNavMock()
const mockFetch = vi.fn<typeof fetch>()

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)
import { ModQueue } from '../mod-queue'

const POSTS_PATH = '/api/v1/communities/credit-cards/posts'
const SHOWN = 'a'.repeat(64)
const CURRENT = `${'b'.repeat(64)}:held`
const REFUSED =
  'This post changed after you loaded it, so it was not rejected. Review the new version, then decide again.'
const BULK_REFUSED =
  'Posts that changed after you loaded them were not rejected and are still selected. Review the new versions, then decide again.'

/** `changed-1` changed after the page loaded; every other post is as it was shown. */
function respond(url: string, init?: RequestInit) {
  const path = new URL(url, window.location.origin).pathname
  if (init?.method === 'PATCH') {
    return Promise.resolve(
      path === `${POSTS_PATH}/changed-1`
        ? Response.json(
            { code: 'COMMUNITY_POST_CONTENT_CHANGED', message: 'The post changed' },
            { status: 409 },
          )
        : new Response(null, { status: 204 }),
    )
  }
  // Reads made on render never settle; the reads after a refusal return the changed post.
  if (!sentPatches().length) return new Promise<Response>(() => {})
  if (path === `${POSTS_PATH}/pending`) {
    return Promise.resolve(
      Response.json(postsPage([makePost('changed-1', 'Edited text', CURRENT)])),
    )
  }
  if (path.endsWith('/reports/pending')) {
    return Promise.resolve(Response.json({ reports: [makeReport('Edited report', CURRENT)] }))
  }
  return new Promise<Response>(() => {})
}

describe('ModQueue refused rejections', () => {
  beforeEach(() => {
    mockNav.reset()
    mockFetch
      .mockReset()
      .mockImplementation((url, init) => respond(url as string, init ?? undefined))
    vi.stubGlobal('fetch', mockFetch)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('says the post changed and shows it as it is now', async () => {
    renderQueue('posts', [makePost('changed-1', 'Shown text', SHOWN)])

    fireEvent.click(screen.getByRole('button', { name: 'Reject' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Reject' }))

    expect(await screen.findByText(REFUSED)).toBeVisible()
    expect(await screen.findByText('Edited text')).toBeVisible()
    expect(sentPatches()).toEqual([
      [`${POSTS_PATH}/changed-1`, { status: 'rejected', reason: '', review_version: SHOWN }],
    ])
  })

  it('keeps the refused post selected when a bulk removal rejects the others', async () => {
    renderQueue('posts', [
      makePost('changed-1', 'Shown text', SHOWN),
      makePost('post-2', 'Unchanged text', SHOWN),
    ])

    fireEvent.click(screen.getByRole('checkbox', { name: /select pending post shown text/i }))
    fireEvent.click(screen.getByRole('checkbox', { name: /select pending post unchanged text/i }))
    fireEvent.click(within(getBulkToolbar()).getByRole('button', { name: 'Remove' }))
    fireEvent.click(within(getBulkToolbar()).getByRole('button', { name: 'Confirm' }))

    expect(await screen.findByText(BULK_REFUSED)).toBeVisible()
    expect(screen.getByText('1 succeeded, 1 failed')).toBeVisible()
    expect(
      await screen.findByRole('checkbox', { name: /select pending post edited text/i }),
    ).toBeChecked()
    expect(screen.queryByText('Unchanged text')).not.toBeInTheDocument()
  })

  it("sends the report's version and reloads the report when it is refused", async () => {
    renderQueue('reports', [], [makeReport('Shown report', SHOWN)])

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove' }))

    expect(await screen.findByText(REFUSED)).toBeVisible()
    expect(await screen.findByText('Edited report')).toBeVisible()
    await waitFor(() =>
      expect(sentPatches()).toEqual([
        [`${POSTS_PATH}/changed-1`, { status: 'rejected', reason: '', review_version: SHOWN }],
      ]),
    )
  })
})

function makePost(
  id: string,
  title: string,
  reviewVersion: string,
): CommunityPostsResponseBody['posts'][string] {
  return {
    id,
    title,
    markdown: 'Please review this.',
    created_at: '2026-05-31T00:00:00.000Z',
    review_version: reviewVersion,
  } as CommunityPostsResponseBody['posts'][string]
}

function makeReport(label: string, reviewVersion: string): CommunityModerationReport {
  return {
    id: 'report-1',
    entity_type: 'post',
    entity_id: 'changed-1',
    target_label: label,
    target_content: null,
    target_path: '/discussion/reported-post',
    target_pending_community_review: true,
    target_review_version: reviewVersion,
    reason: 'spam',
    status: 'pending',
    report_count: 1,
    created_at: '2026-05-31T00:00:00.000Z',
  } as CommunityModerationReport
}

function postsPage(posts: CommunityPostsResponseBody['posts'][string][]) {
  return {
    results: posts.map(post => ({ __entity_type: 'post' as const, id: post.id })),
    page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
    posts: Object.fromEntries(posts.map(post => [post.id, post])),
    posts_metrics: {},
  } satisfies CommunityPostsResponseBody
}

function sentPatches() {
  return mockFetch.mock.calls.flatMap(([url, init]) =>
    init?.method === 'PATCH'
      ? [[new URL(url as string, window.location.origin).pathname, JSON.parse(init.body as string)]]
      : [],
  )
}

function renderQueue(
  tab: 'posts' | 'reports',
  posts: CommunityPostsResponseBody['posts'][string][],
  reports: CommunityModerationReport[] = [],
) {
  render(
    <ModQueue
      data={postsPage(posts)}
      reportsData={{ reports }}
      communitySlug='credit-cards'
    />,
  )
  fireEvent.mouseDown(screen.getByRole('tab', { name: new RegExp(tab, 'i') }))
}

function getBulkToolbar(): HTMLElement {
  return screen.getByText(/\d+ item(?:s)? selected/).parentElement!.parentElement!
}

import {
  makePost,
  makeReport,
  postsPage,
} from '@/test-helpers/components/communities/mod-queue-rejection'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import { LocaleProvider } from '@/lib/i18n/ui-locale-context'
import { loadJsonMessages } from '@/lib/i18n/load-json-messages'
import { mergeMessages } from '@/lib/i18n/use-translations'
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
function respond(url: string, init?: RequestInit, retryStatus = 204) {
  const path = new URL(url, window.location.origin).pathname
  if (init?.method === 'PATCH') {
    if (path !== `${POSTS_PATH}/changed-1`) return Promise.resolve(noContent())
    const { review_version } = JSON.parse(init.body as string) as { review_version: string }
    if (review_version !== CURRENT) {
      return Promise.resolve(
        Response.json(
          { code: 'COMMUNITY_POST_CONTENT_CHANGED', message: 'The post changed' },
          { status: 409 },
        ),
      )
    }
    return Promise.resolve(
      retryStatus === 204
        ? noContent()
        : Response.json({ message: 'Broken' }, { status: retryStatus }),
    )
  }
  // Reads made on render never settle; the reads after a refusal return the changed post.
  if (!sentPatches().length) return new Promise<Response>(() => {})
  if (path === `${POSTS_PATH}/pending`) {
    return Promise.resolve(
      Response.json(
        postsPage([
          makePost('changed-1', 'Edited text', CURRENT),
          makePost('post-3', 'Waiting text', SHOWN),
        ]),
      ),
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

  it('unlocks the reason with the draft intact on a failed rejection', async () => {
    renderQueue('posts', [makePost('changed-1', 'Shown text', SHOWN)])
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }))
    const reason = screen.getByRole('textbox', { name: 'Rejection reason' })
    fireEvent.change(reason, { target: { value: 'Please credit the photographer' } })
    mockFetch.mockResolvedValueOnce(Response.json({ message: 'Unavailable' }, { status: 500 }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Reject' }))
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(reason).toHaveValue('Please credit the photographer')
    expect(reason).not.toHaveAttribute('readonly')
    expect(screen.getByRole('button', { name: 'Confirm Reject' })).toBeEnabled()
  })

  it('keeps the conflict visible when another decision empties the queue', async () => {
    mockFetch.mockImplementation((url, init) => {
      if (init?.method === 'PATCH')
        return Promise.resolve(
          Response.json(
            { message: 'Community post review has already been reviewed' },
            { status: 409 },
          ),
        )
      if (
        sentPatches().length &&
        new URL(url as string, window.location.origin).pathname === `${POSTS_PATH}/pending`
      )
        return Promise.resolve(Response.json(postsPage([])))
      return new Promise<Response>(() => {})
    })
    renderQueue('posts', [makePost('changed-1', 'Shown text', SHOWN)])
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Reject' }))
    await waitFor(() => expect(screen.queryByText('Shown text')).not.toBeInTheDocument())
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The review status changed. Your rejection was not applied.',
    )
  })

  it('keeps the refused post selected when a bulk removal rejects the others', async () => {
    await refuseInBulk()

    expect(screen.getByText('1 succeeded, 1 failed')).toBeVisible()
    expect(screen.getByRole('checkbox', { name: /select pending post edited text/i })).toBeChecked()
    expect(screen.queryByText('Unchanged text')).not.toBeInTheDocument()
  })

  it('drops the refusal when the bulk removal is confirmed again and succeeds', async () => {
    await refuseInBulk()

    confirmBulkRemoval()

    await waitFor(() => expect(screen.queryByText('Edited text')).not.toBeInTheDocument())
    expect(screen.queryByText(BULK_REFUSED)).not.toBeInTheDocument()
    expect(sentPatches().at(-1)).toEqual([
      `${POSTS_PATH}/changed-1`,
      { status: 'rejected', reason: '', review_version: CURRENT },
    ])
  })

  it('drops the refusal when the next bulk removal fails for another reason', async () => {
    await refuseInBulk()
    mockFetch.mockImplementation((url, init) => respond(url as string, init ?? undefined, 500))

    confirmBulkRemoval()

    expect(await screen.findByText('0 succeeded, 1 failed')).toBeVisible()
    expect(screen.queryByText(BULK_REFUSED)).not.toBeInTheDocument()
  })

  it('keeps the refusal through a cancelled confirm and drops it on the next one', async () => {
    await refuseInBulk()

    fireEvent.click(within(getBulkToolbar()).getByRole('button', { name: 'Remove' }))
    fireEvent.click(within(getBulkToolbar()).getByRole('button', { name: 'Cancel' }))
    expect(screen.getByText(BULK_REFUSED)).toBeVisible()
    confirmBulkRemoval()

    await waitFor(() => expect(screen.queryByText('Edited text')).not.toBeInTheDocument())
    expect(screen.queryByText(BULK_REFUSED)).not.toBeInTheDocument()
  })

  it('drops the refusal when the selection it describes is cleared', async () => {
    await refuseInBulk()

    fireEvent.click(within(getBulkToolbar()).getByRole('button', { name: 'Clear' }))

    expect(screen.queryByText(BULK_REFUSED)).not.toBeInTheDocument()
  })

  it.each([undefined, 'CONFLICT'])(
    'translates a pending report rejection after the reports refresh (%s)',
    async code => {
      mergeMessages('es', await loadJsonMessages('es'))
      mockFetch.mockImplementation((url, init) => {
        if (init?.method === 'PATCH')
          return Promise.resolve(
            Response.json({ code, message: 'Already reviewed' }, { status: 409 }),
          )
        if (
          sentPatches().length &&
          new URL(url as string, window.location.origin).pathname.endsWith('/reports/pending')
        )
          return Promise.resolve(Response.json({ reports: [] }))
        return new Promise<Response>(() => {})
      })
      render(
        <LocaleProvider locale='es'>
          <ModQueue
            data={postsPage([])}
            reportsData={{ reports: [makeReport('Shown report', SHOWN)] }}
            communitySlug='credit-cards'
          />
        </LocaleProvider>,
      )
      fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }))
      fireEvent.click(
        within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Eliminar' }),
      )
      await waitFor(() => expect(screen.queryByText('Shown report')).not.toBeInTheDocument())
      expect(screen.getByRole('alert')).toHaveTextContent(
        'El estado de la revisión cambió. No se aplicó tu rechazo.',
      )
    },
  )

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

function noContent() {
  return new Response(null, { status: 204 })
}

async function refuseInBulk() {
  renderQueue('posts', [
    makePost('changed-1', 'Shown text', SHOWN),
    makePost('post-2', 'Unchanged text', SHOWN),
    // Never selected, so the queue is still on screen once the others are decided.
    makePost('post-3', 'Waiting text', SHOWN),
  ])
  fireEvent.click(screen.getByRole('checkbox', { name: /select pending post shown text/i }))
  fireEvent.click(screen.getByRole('checkbox', { name: /select pending post unchanged text/i }))
  confirmBulkRemoval()
  await screen.findByText(BULK_REFUSED)
  await screen.findByText('Edited text')
  await waitFor(() =>
    expect(within(getBulkToolbar()).getByRole('button', { name: 'Remove' })).toBeEnabled(),
  )
}

function confirmBulkRemoval() {
  fireEvent.click(within(getBulkToolbar()).getByRole('button', { name: 'Remove' }))
  fireEvent.click(within(getBulkToolbar()).getByRole('button', { name: 'Confirm' }))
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

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import { approveApplication, rejectApplication } from '@/lib/api/client'
import type { CommunityApplicationsResponseBody } from '@/types/api-responses/community-applications'
import { ApplicationReview } from '../application-review'

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)
vi.mock(import('@/lib/api/client'), async importOriginal => ({
  ...(await importOriginal()),
  approveApplication: vi.fn<VitestLooseMock>(),
  rejectApplication: vi.fn<VitestLooseMock>(),
}))
createNavMock()

function makePage(ids: string[]): CommunityApplicationsResponseBody {
  return {
    results: ids.map(id => ({ __entity_type: 'community_application_summary', id })),
    page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
    community_application_summaries: Object.fromEntries(
      ids.map(id => [
        id,
        {
          __entity_type: 'community_application_summary',
          id,
          user_id: `user-${id}`,
          status: 'pending',
          message_preview: null,
          answer_count: 0,
          created_at: '2026-05-24T00:00:00.000Z',
        },
      ]),
    ),
    users: {},
  }
}

function review(ids: string[]) {
  return (
    <ApplicationReview
      data={makePage(ids)}
      communitySlug='test-community'
    />
  )
}

function press(name: string) {
  const button = screen
    .getAllByRole('button', { name })
    .find(candidate => !candidate.hasAttribute('disabled'))!
  act(() => button.focus())
  fireEvent.click(button)
}

function firstButton(name: string) {
  return screen.getAllByRole('button', { name })[0]
}

describe('ApplicationReview focus', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(approveApplication).mockResolvedValue(undefined as never)
    vi.mocked(rejectApplication).mockResolvedValue(undefined as never)
  })

  it.each(['first', 'second'])(
    'keeps each application busy when the %s request settles first',
    async order => {
      const first = Promise.withResolvers<void>()
      const second = Promise.withResolvers<void>()
      vi.mocked(approveApplication)
        .mockReturnValueOnce(first.promise)
        .mockReturnValueOnce(second.promise)
      render(review(['a', 'b', 'c']))
      const [a, b, c] = screen.getAllByRole('button', { name: 'Approve' })
      const [rejectA, rejectB] = screen.getAllByRole('button', { name: 'Reject' })
      fireEvent.click(a!)
      fireEvent.click(b!)
      expect(a).toBeDisabled()
      expect(b).toBeDisabled()
      expect(rejectA).toBeDisabled()
      expect(rejectB).toBeDisabled()
      expect(c).toBeEnabled()
      fireEvent.click(a!)
      expect(approveApplication).toHaveBeenCalledTimes(2)
      const [done, remaining] =
        order === 'first' ? ([first, second] as const) : ([second, first] as const)
      await act(async () => done.reject(new Error('offline')))
      expect(order === 'first' ? a : b).toBeEnabled()
      expect(order === 'first' ? b : a).toBeDisabled()
      await act(async () => remaining.resolve())
      expect(screen.getByText('Approved')).toBeVisible()
      expect(screen.getAllByRole('button', { name: 'Approve' })).toHaveLength(2)
    },
  )

  it('keeps separate reasons while a rejection is pending', async () => {
    const saving = Promise.withResolvers<void>()
    vi.mocked(rejectApplication).mockReturnValueOnce(saving.promise)
    render(review(['a', 'b']))
    press('Reject')
    fireEvent.change(screen.getByLabelText('Rejection reason'), { target: { value: 'First' } })
    press('Confirm Reject')
    expect(firstButton('Cancel')).toBeDisabled()
    press('Reject')
    const reasons = screen.getAllByLabelText('Rejection reason')
    fireEvent.change(reasons[1]!, { target: { value: 'Second' } })
    await act(async () => saving.reject(new Error('offline')))
    expect(reasons[0]).toHaveValue('First')
    expect(reasons[1]).toHaveValue('Second')
  })

  it.each([
    [0, 1],
    [1, 0],
  ])('returns to the right Reject button when cancelling draft %i then %i', (first, second) => {
    render(review(['a', 'b']))
    press('Reject')
    press('Reject')
    const cancelButtons = screen.getAllByRole('button', { name: 'Cancel' })
    for (const index of [first, second]) {
      const cancel = cancelButtons[index]!
      const row = cancel.closest('[data-focus-row]')!
      act(() => cancel.focus())
      fireEvent.click(cancel)
      expect(row.querySelector('[data-focus-return]')).toHaveFocus()
    }
  })

  it('stays on the application just rejected with a different draft open', async () => {
    render(review(['a', 'b']))
    press('Reject')
    press('Reject')
    const confirm = screen.getAllByRole('button', { name: 'Confirm Reject' })[1]!
    act(() => confirm.focus())
    fireEvent.click(confirm)
    await screen.findByText('Rejected')
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Show details' })[1]).toHaveFocus(),
    )
  })

  it('returns to the failed newer approval even while the older one is pending', async () => {
    const older = Promise.withResolvers<void>()
    const newer = Promise.withResolvers<void>()
    vi.mocked(approveApplication)
      .mockReturnValueOnce(older.promise)
      .mockReturnValueOnce(newer.promise)
    render(review(['a', 'b']))
    const second = screen.getAllByRole('button', { name: 'Approve' })[1]!
    press('Approve')
    press('Approve')
    act(() => second.blur())
    await act(async () => newer.reject(new Error('offline')))
    expect(second).toHaveFocus()
    await act(async () => older.resolve())
    expect(second).toHaveFocus()
  })

  it('moves to the reason when Reject opens it, and back on Cancel', () => {
    render(review(['a', 'b']))
    press('Reject')
    expect(screen.getByLabelText('Rejection reason')).toHaveFocus()
    press('Cancel')
    expect(firstButton('Reject')).toHaveFocus()
  })

  it('preserves an overlong reason and accepts the trimmed server limit after correction', async () => {
    render(review(['a']))
    press('Reject')
    const reason = screen.getByLabelText('Rejection reason')
    const limit = 'x'.repeat(1000)
    fireEvent.change(reason, { target: { value: `${limit}y` } })
    expect(reason).toHaveAccessibleDescription('Use 1000 characters or fewer.')
    expect(reason).toHaveValue(`${limit}y`)
    expect(firstButton('Confirm Reject')).toBeDisabled()
    fireEvent.click(firstButton('Confirm Reject')!)
    expect(rejectApplication).not.toHaveBeenCalled()
    fireEvent.change(reason, { target: { value: ` ${limit} ` } })
    expect(firstButton('Confirm Reject')).toBeEnabled()
    expect(screen.queryByRole('alert')).toBeNull()
    press('Confirm Reject')
    await screen.findByText('Rejected')
    expect(rejectApplication).toHaveBeenCalledOnce()
  })

  it('stays on a rejected application, then moves on when the refresh removes it', async () => {
    const { rerender } = render(review(['a', 'b']))
    press('Reject')
    press('Confirm Reject')
    await screen.findByText('Rejected')
    // The focus moves in an effect, which can run after the text appears.
    await waitFor(() => {
      expect(firstButton('Show details')).toHaveFocus()
    })

    rerender(review(['b']))
    await waitFor(() => {
      expect(screen.queryByText('Rejected')).not.toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Reject' })).toHaveFocus()
  })

  it('moves to the empty message when the last application is approved', async () => {
    const { rerender } = render(review(['a']))
    press('Approve')
    await screen.findByText('Approved')
    // The focus moves in an effect, which can run after the text appears.
    await waitFor(() => {
      expect(firstButton('Show details')).toHaveFocus()
    })

    rerender(review([]))
    const empty = await screen.findByText('No applications to review')
    expect(empty.closest('[data-focus-fallback]')).toHaveFocus()
  })

  it.each([
    { name: 'Approve', open: [] },
    { name: 'Confirm Reject', open: ['Reject'] },
  ])('returns to $name when its request fails', async ({ name, open }) => {
    vi.mocked(approveApplication).mockRejectedValue(new Error('offline'))
    vi.mocked(rejectApplication).mockRejectedValue(new Error('offline'))
    render(review(['a', 'b']))
    for (const opener of open) press(opener)
    press(name)
    // A browser drops the focus from a disabled button, which jsdom does not do.
    act(() => (document.activeElement as HTMLElement).blur())
    await screen.findByText(/^Failed to/)
    await waitFor(() => {
      expect(firstButton(name)).toHaveFocus()
    })
  })

  it('returns to the card whose form was cancelled while another is being approved', () => {
    vi.mocked(approveApplication).mockReturnValue(new Promise(() => {}) as never)
    render(review(['a', 'b']))
    press('Approve')
    press('Reject')
    press('Cancel')
    expect(screen.getAllByRole('button', { name: 'Reject' })[1]).toHaveFocus()
  })
})

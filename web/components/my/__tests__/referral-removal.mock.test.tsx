import '@/test-helpers/next-navigation.mock-support'
import { act, fireEvent, render, screen, within, waitFor } from '@testing-library/react'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { makeUserReferralLink } from '@/test-helpers/api-responses/referral-links'
import { deleteReferralLink } from '@/lib/api/client/referral-links'
import onError from '@/lib/on-error'
import { ReferralLinksManager } from '../referral-links-manager'

vi.mock(import('@/lib/api/client/referral-links'), async original => ({
  ...(await original()),
  deleteReferralLink: vi.fn<typeof deleteReferralLink>(),
}))
vi.mock(import('@/lib/on-error'), () => ({
  default: vi.fn<VitestLooseMock>(),
  onSuccess: vi.fn<VitestLooseMock>(),
}))

function press(button: HTMLElement) {
  act(() => button.focus())
  fireEvent.click(button)
  if (button.matches(':disabled')) act(() => button.blur())
}

function links() {
  const initialLinks = ['first', 'other'].map(id =>
    makeUserReferralLink({ id, label: id, parent_link_id: null }),
  )
  render(
    <ReferralLinksManager
      initialLinks={initialLinks}
      initialPageInfo={null}
      hasPlusTier={false}
    />,
  )
  return screen.getAllByRole('listitem').map(row => within(row))
}

describe('Referral link removal', () => {
  beforeEach(() => vi.clearAllMocks())

  it.each([
    [0, 1],
    [1, 0],
  ])('cancels row %i and then row %i without moving to another link', (first, second) => {
    const rows = links()
    for (const row of rows) {
      press(row.getByRole('button', { name: 'Delete' }))
      expect(row.getByRole('button', { name: 'Confirm' })).toHaveFocus()
    }
    for (const index of [first, second]) {
      const row = rows[index]!
      press(row.getByRole('button', { name: 'Cancel' }))
      expect(row.getByRole('button', { name: 'Edit label' })).toHaveFocus()
    }
    expect(deleteReferralLink).not.toHaveBeenCalled()
  })

  it('keeps the failed prompt open for retry and restores focus to Cancel', async () => {
    const deletion = Promise.withResolvers<void>()
    vi.mocked(deleteReferralLink)
      .mockReturnValueOnce(deletion.promise)
      .mockResolvedValueOnce(undefined)
    const row = links()[0]!
    press(row.getByRole('button', { name: 'Delete' }))
    const confirm = row.getByRole('button', { name: 'Confirm' })
    const cancel = row.getByRole('button', { name: 'Cancel' })
    press(confirm)
    expect(confirm).toBeDisabled()
    expect(confirm).toHaveAttribute('aria-busy', 'true')
    expect(cancel).toBeDisabled()
    fireEvent.click(cancel)
    fireEvent.click(confirm)
    expect(deleteReferralLink).toHaveBeenCalledExactlyOnceWith('first')
    const error = new Error('offline')
    await act(async () => deletion.reject(error))
    expect(onError).toHaveBeenCalledWith(
      error,
      expect.objectContaining({ fallback: 'Failed to remove link' }),
    )
    expect(confirm).toBeEnabled()
    expect(confirm).not.toHaveAttribute('aria-busy')
    expect(cancel).toBeEnabled()
    expect(cancel).toHaveFocus()
    press(confirm)
    await waitFor(() => expect(screen.queryByText('first')).not.toBeInTheDocument())
    expect(deleteReferralLink).toHaveBeenNthCalledWith(2, 'first')
    expect(screen.getByText('other')).toBeVisible()
  })

  it('keeps the other removal busy when a concurrent request fails', async () => {
    const a = Promise.withResolvers<void>()
    const b = Promise.withResolvers<void>()
    vi.mocked(deleteReferralLink).mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise)
    const rows = links()
    for (const row of rows) {
      press(row.getByRole('button', { name: 'Delete' }))
      press(row.getByRole('button', { name: 'Confirm' }))
    }
    await act(async () => a.reject(new Error('offline')))
    const cancel = rows[0]!.getByRole('button', { name: 'Cancel' })
    expect(cancel).toBeEnabled()
    expect(rows[1]!.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    expect(rows[1]!.getByRole('button', { name: 'Confirm' })).toBeDisabled()
    await act(async () => b.resolve())
    expect(cancel).toHaveFocus()
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
  })
})

import '@/test-helpers/next-navigation.mock-support'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import {
  sendPostToFollowers,
  sharePostWithFollowers,
} from '@/lib/api/client/post-follower-distributions'
import type { FollowerDistributionAcceptedResponseBody } from '@/types/api-responses'
import { FollowerShareActions } from '../follower-share-actions'

const { onError } = vi.hoisted(() => ({ onError: vi.fn<VitestLooseMock>() }))
vi.mock(import('@/lib/on-error'), async original => ({
  ...(await original()),
  default: onError,
  onSuccess: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/auth/context'), () => ({
  useOptionalAuth: vi.fn<VitestLooseMock>().mockReturnValue({
    currentUser: { id: 'me', shares_visibility: 'followers' },
    isAuthenticated: true,
  }),
  useAuth: vi
    .fn<VitestLooseMock>()
    .mockReturnValue({ currentUser: { id: 'me' }, isAuthenticated: true }),
}))
vi.mock(import('@/lib/api/client/post-follower-distributions'), () => ({
  sendPostToFollowers: vi.fn<VitestLooseMock>(),
  sharePostWithFollowers: vi.fn<VitestLooseMock>(),
}))

function openDraft(action: string, note: string) {
  fireEvent.click(screen.getByRole('button', { name: action }))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: note } })
}

describe('pending follower note drafts', () => {
  it('asks before dismissing a pending note and keeps it editable when the send fails', async () => {
    const send = Promise.withResolvers<FollowerDistributionAcceptedResponseBody>()
    vi.mocked(sendPostToFollowers).mockReturnValueOnce(send.promise)
    render(
      <FollowerShareActions
        entityType='post'
        entityId='post-1'
      />,
    )
    openDraft('Send to followers', 'Try this one')
    fireEvent.click(screen.getByRole('button', { name: 'Send now' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('alertdialog')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
    await act(async () => send.reject(new Error('Unavailable')))
    expect(onError).toHaveBeenCalled()
    expect(screen.getByRole('textbox')).toBeEnabled()
    expect(screen.getByRole('textbox')).toHaveValue('Try this one')
  })

  it.each([
    ['Share with a note', 'Send to followers', sharePostWithFollowers],
    ['Send to followers', 'Share with a note', sendPostToFollowers],
  ] as const)('keeps a new draft when an earlier %s succeeds', async (first, next, submit) => {
    const pending = Promise.withResolvers<FollowerDistributionAcceptedResponseBody>()
    vi.mocked(submit).mockReturnValueOnce(pending.promise)
    render(
      <FollowerShareActions
        entityType='post'
        entityId='post-1'
      />,
    )
    openDraft(first, 'Submitted')
    fireEvent.click(
      screen.getByRole('button', { name: first === 'Send to followers' ? 'Send now' : first }),
    )
    expect(submit).toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    fireEvent.click(screen.getByRole('button', { name: 'Leave' }))
    openDraft(next, 'Unsent draft')
    await act(async () =>
      pending.resolve({ status: 'accepted', distribution_id: 'distribution-1' }),
    )
    expect(screen.getByRole('textbox')).toHaveValue('Unsent draft')
    expect(screen.getByRole('textbox')).toBeEnabled()
  })
})

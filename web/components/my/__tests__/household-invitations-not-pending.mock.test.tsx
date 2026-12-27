import { act, fireEvent, render, screen } from '@testing-library/react'
import { ApiError } from '@vouchington/api-client'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import { HouseholdInvitations } from '../household-invitations'
import * as api from '@/lib/api/client/household-invitations'
import {
  makeHouseholdInvitation,
  makeHouseholdInvitationPage,
} from '@/test-helpers/api-responses/household-invitations'

vi.mock(import('next/navigation'), () => navMockModule)

describe('HouseholdInvitations no longer pending', () => {
  const nav = createNavMock()
  afterEach(() => {
    vi.restoreAllMocks()
    nav.reset()
  })

  it('drops an invitation that was answered or revoked elsewhere and reloads the page data', async () => {
    const toastError = vi.spyOn(toast, 'error').mockReturnValue('toast')
    vi.spyOn(api, 'acceptHouseholdInvitation').mockRejectedValueOnce(
      new ApiError('Invitation is no longer pending', 409, {
        code: 'HOUSEHOLD_INVITATION_NOT_PENDING',
      }),
    )
    render(
      <HouseholdInvitations
        kind='received'
        initialPage={makeHouseholdInvitationPage([makeHouseholdInvitation()])}
      />,
    )

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Accept' })))

    expect(screen.getByText('No pending invitations.')).toBeInTheDocument()
    expect(toastError).toHaveBeenCalledExactlyOnceWith(
      'This invitation was already answered or revoked.',
    )
    expect(nav.refresh).toHaveBeenCalledOnce()
  })
})
